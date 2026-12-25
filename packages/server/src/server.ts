import { jsonifyError, Session } from '@coremcp/core';

import {
  getVersionedValidators,
  JSONRPC_VERSION,
  SESSION_PROTOCOL_VERSIONS,
  negotiateProtocolVersion,
} from '@coremcp/protocol';

import { DEFAULT_INACTIVITY_TIMEOUT_MS } from '#constants/defaults';
import { resolveHandlers } from '#handlers';
import { createProfile } from '#profile';
import { StatelessDispatcher } from '#stateless';
import {
  broadcastListChanged,
  broadcastResourceUpdate,
  cleanupInactiveSessions,
  createSessionData,
  generateSessionId,
  notifySessionInitialized,
  processRequest,
  processNotification,
  replayUndeliveredEvents,
  streamSessionNotifications,
  validateSessionExists,
  openNewSession,
  resumeSession,
  subscribeToResource,
  unsubscribeFromResource,
} from '#utilities';

import type { Log, SessionStore } from '@coremcp/core';
import type {
  InitializeRequest,
  JsonRpcMessage,
  JsonRpcNotificationEnvelope,
  JsonRpcRequestEnvelope,
  ServerCapabilities,
  Tool,
} from '@coremcp/protocol';

import type { ServerProfile } from '#profile';
import type { ListName } from '#stateless';
import type {
  ConnectionContext,
  McpServerOptions,
  ServerRequestHandler,
} from '#types';
import type { RequestContext, SubscriptionMap } from '#utilities';

const {
  requests: { initialize: validateInitializeRequest },
} = await getVersionedValidators('2024-11-05');

/** mcp server implementation that handles json-rpc protocol communication */
export class McpServer {
  // private fields //

  /** what the server offers to all clients */
  #profile: ServerProfile;
  /** optional session storage backend for persisting session state */
  #sessionStorage?: SessionStore;
  /** resolved handler functions */
  #handlers: ServerRequestHandler;
  /** logs server operations */
  #log?: Log;
  /** subscription management - maps resource uri to set of subscribed session ids */
  #subscriptions: SubscriptionMap = new Map();
  /** active sessions map for broadcasting notifications */
  #activeSessions = new Map<string, Session>();
  /** sessions being loaded, each settles once it is active or failed to load */
  readonly #upcomingSessions = new Map<string, Promise<void>>();
  /** custom session ID generator function */
  #sessionIdGenerator?: () => string;
  /** answers requests that belong to no session */
  #stateless: StatelessDispatcher;
  /** lifecycle callback invoked after session initialized */
  #onSessionInitialized?: (sessionId: string, userId?: string) => Promise<void>;

  // constructor //

  /**
   * creates a new mcp server instance with the specified configuration
   * @param params configuration options for the mcp server
   */
  constructor(params: McpServerOptions) {
    this.#log = params.log;
    this.#sessionStorage = params.sessionStore;
    this.#sessionIdGenerator = params.sessionIdGenerator;
    this.#onSessionInitialized = params.onSessionInitialized;
    this.#handlers = resolveHandlers(params.handlers);
    this.#profile = createProfile(params);
    this.#stateless = new StatelessDispatcher({
      profile: this.#profile,
      handlers: this.#handlers,
      cacheHint: params.cacheHint,
      log: this.#log,
    });
  }

  // public getters //

  /**
   * retrieves the server's capability declaration
   * @returns frozen server capabilities object
   */
  public get capabilities(): ServerCapabilities {
    return this.#profile.capabilities;
  }

  /**
   * retrieves server status including pending requests and active sessions
   * @returns object containing pending request count and total session count
   */
  public get status(): { pendingRequests: number; totalSessions: number } {
    return {
      pendingRequests: [...this.#activeSessions.values()].reduce(
        (total, session) => total + session.activeRequests.size,
        this.#stateless.pendingRequests,
      ),
      totalSessions: this.#activeSessions.size,
    };
  }

  // public methods //

  /**
   * initializes or resumes a session for a client connection
   * @param params initialization request parameters from the client
   * @param context connection context including session and transport information
   * @returns initialized or resumed session instance
   */
  public async initializeSession(
    params: InitializeRequest['params'],
    context: ConnectionContext,
  ): Promise<Session> {
    this.#log?.('debug', 'initializing client session', { params });

    // negotiate protocol version - use the highest supported version that the server support if unmatched
    const negotiatedVersion = negotiateProtocolVersion(
      params.protocolVersion,
      SESSION_PROTOCOL_VERSIONS,
    );

    // generate session ID using custom generator or default
    const sessionId = generateSessionId({
      generator: this.#sessionIdGenerator,
      log: this.#log,
    });

    const { capabilities, ...offering } = this.#profile;
    const data = createSessionData({
      ...offering,
      sessionId,
      protocolVersion: negotiatedVersion,
      userId: context.userId,
      clientInfo: params.clientInfo,
      clientCapabilities: params.capabilities,
      serverCapabilities: capabilities,
    });

    // store the new session to the store
    await this.#sessionStorage?.set(data);

    const session = new Session(data, {
      store: this.#sessionStorage,
      log: this.#log,
      hooks: {
        // subscription management //
        onSubscribe: async (uri) =>
          subscribeToResource(this.#subscriptions, uri, data.id),
        onUnsubscribe: async (uri) =>
          unsubscribeFromResource(this.#subscriptions, uri, data.id),
      },
    });
    await openNewSession(session, context.channelId, this.#sessionStorage);

    // add previously registered subscriptions
    /* istanbul ignore next */
    for (const uri of session.subscriptions) {
      subscribeToResource(this.#subscriptions, uri, session.id);
    }

    // track active session for broadcasting
    this.#activeSessions.set(session.id, session);

    this.#log?.('info', `client session initialized successfully`, {
      protocolVersion: session.protocolVersion,
      capabilities: session.capabilities,
    });

    // notify session initialization (fire-and-forget)
    notifySessionInitialized({
      callback: this.#onSessionInitialized,
      sessionId: session.id,
      userId: context.userId,
      log: this.#log,
    });

    return session;
  }

  /**
   * handles incoming json-rpc messages from clients
   * @param message the json-rpc message to process
   * @param context connection context for the request
   * @param options optional configuration for message handling
   * @param options.onInitialize callback invoked after session initialization
   * @returns promise that resolves when message processing is complete
   */
  public async handleMessage(
    message: JsonRpcMessage,
    context: ConnectionContext,
    options?: { onInitialize?: (session: Session) => void },
  ): Promise<void> {
    // IMPORTANT NOTE: handleMessage will not disconnect the channel at the end; it only write to the channel in response to any incoming requests

    try {
      // REQUESTS WITHOUT A SESSION //
      if (await this.#stateless.accept(message, context)) {
        return;
      }

      // FIRST REQUEST //
      if (message.method === 'initialize' && 'params' in message) {
        // validate initialization-specific parameters
        const initial = validateInitializeRequest(message);

        // create session with http transport context
        const session = await this.initializeSession(initial.params, context);

        /* istanbul ignore next - onInitialize callback is optional and tested separately */
        options?.onInitialize?.(session);

        return await this.handleRequestMessage({
          message,
          session,
          write: context.write,
          channelId: context.channelId,
        });
      }

      // OTHER CASES //

      const session = await this.#resumeSession(context);

      // handle SPECIAL CASE ping after session validation //
      if (message.method === 'ping' && message.id) {
        // NOTE: all ping messages will not be logged to the session
        return await context.write({
          jsonrpc: JSONRPC_VERSION,
          id: message.id,
          result: {},
        });
      }

      /* istanbul ignore next */
      if (message.result || message.error) {
        /* istanbul ignore next */
        return await session.addEvent({
          type: 'client-message',
          responseToRequestId: message.id,
          message,
        });
      }

      return message.id !== undefined
        ? await this.handleRequestMessage({
            message,
            session,
            write: context.write,
            channelId: context.channelId,
          })
        : await this.handleNotificationMessage(message, session);
    } catch (exception) {
      // errors from validateInitializeRequest, initializeSession, or resumeSession
      this.#log?.('error', `failed to handle JSON-RPC message`, {
        message,
        error: jsonifyError(exception),
      });

      throw exception;
    }
  }

  /**
   * resumes a previously disconnected request
   * @param context connection context for the session to resume
   * @returns promise that resolves when the resumed message handling is complete
   */
  public async resumeMessage(context: ConnectionContext): Promise<void> {
    const { sessionId } = context;

    this.#log?.('debug', `resuming session`, { sessionId });

    const session = await this.#resumeSession(context);

    this.#log?.('debug', `session found`, { sessionId });

    const stopStreaming = streamSessionNotifications({
      session,
      context,
      sessionStorage: this.#sessionStorage,
      log: this.#log,
    });

    void context.waitUntilClosed.then(async () => {
      // stop receiving notification when the connection is closed
      stopStreaming();
      this.#log?.('debug', `terminating notification broadcast`, { sessionId });

      // record the channel closure without removing the session from
      // active sessions so that subsequent POST requests can still
      // find the session via resumeSession
      // the client is gone, so that nobody else would hear about a failure
      await session
        .addEvent({ type: 'channel-ended', channelId: context.channelId })
        .catch((error: unknown) => {
          this.#log?.('error', 'failed to record the end of a channel', {
            sessionId,
            error: jsonifyError(error),
          });
        });
    });

    /* istanbul ignore next */
    const replayed = await replayUndeliveredEvents({ session, context });

    /* istanbul ignore next */
    return replayed ?? context.waitUntilClosed;
  }

  /**
   * terminates an active session and cleans up associated resources
   * @param context connection context for authentication and session identifier to terminate
   */
  public async terminateSession(context: ConnectionContext): Promise<void> {
    const { sessionId } = context;
    this.#log?.('debug', 'terminating session', { sessionId });
    const session = await this.#resumeSession(context);

    // clean up active session and remove from storage
    const activeSession = this.#activeSessions.get(session.id);
    // if we have an active session, clean it up properly
    if (activeSession) {
      // use pauseSession to handle subscription cleanup
      await this.pauseSession(activeSession);
    }

    // remove session from storage
    await this.#sessionStorage?.drop(session.id);

    this.#log?.('info', 'session terminated successfully', { sessionId });
  }

  /**
   * handles incoming json-rpc request messages by routing them to appropriate handlers
   * @param context request context containing message, session, write function, and channel id
   * @param context.message request envelope to answer
   * @param context.session session the request belongs to
   * @param context.write sends the response back to the client
   * @param context.channelId channel the request arrived on
   * @returns promise that resolves when the response is written
   */
  public async handleRequestMessage(context: RequestContext): Promise<void> {
    return processRequest(context, {
      handlers: this.#handlers,
      log: this.#log,
    });
  }

  /**
   * handles incoming json-rpc notification messages by routing them to appropriate handlers
   * @param message json-rpc notification envelope
   * @param session current client session
   * @returns promise that resolves when notification processing is complete
   * @throws {import('@coremcp/protocol').JsonRpcError} when notification method is unknown
   */
  public async handleNotificationMessage(
    message: JsonRpcNotificationEnvelope,
    session: Session,
  ): Promise<void> {
    return processNotification(message, session, this.#log);
  }

  /**
   * tells every client subscribed to a resource that it changed
   * @param uri resource uri that was updated
   */
  public async notifyResourceUpdate(uri: string): Promise<void> {
    await Promise.all([
      broadcastResourceUpdate(this.#subscriptions, this.#activeSessions, uri),
      this.#stateless.subscriptions.notifyResourceUpdate(uri),
    ]);
  }

  /**
   * tells clients that a list has new content
   *
   * clients with a session always hear about it, others when they opened a
   * stream asking for it.
   * @param list list that changed
   */
  public async notifyListChanged(list: ListName): Promise<void> {
    if (!this.#profile.capabilities[list]?.listChanged) {
      return;
    }

    await Promise.all([
      broadcastListChanged(this.#activeSessions, list),
      this.#stateless.subscriptions.notifyListChanged(list),
    ]);
  }

  /**
   * finds the definition of the tool a request without a session calls
   * @param message tool call received from the client
   * @param context connection the request arrived on
   * @returns definition as clients see it, undefined when there is no such tool
   */
  public async findTool(
    message: JsonRpcRequestEnvelope,
    context: ConnectionContext,
  ): Promise<Tool | undefined> {
    return this.#stateless.findTool(message, context);
  }

  /** ends open streams and waits until their clients have been told */
  public async close(): Promise<void> {
    for (const session of this.#activeSessions.values()) {
      session.unwatchStore();
    }

    await this.#stateless.close();
  }

  /**
   * removes a session from the active list when the client disconnect
   * @param session session to remove
   */
  public async pauseSession(session: Session): Promise<void> {
    await session.addEvent({ type: 'channel-ended' });
    session.unwatchStore();

    // remove from active sessions
    this.#activeSessions.delete(session.id);

    // remove from all subscriptions
    for (const uri of session.subscriptions) {
      this.#subscriptions.get(uri)?.delete(session.id);
    }
  }

  /**
   * cleans up sessions inactive for specified duration
   * @param inactivityTimeoutMs milliseconds of inactivity threshold (default: 300000 = 5 minutes)
   * @returns number of sessions cleaned up
   */
  public cleanupInactiveSessions(
    inactivityTimeoutMs = DEFAULT_INACTIVITY_TIMEOUT_MS,
  ): number {
    return cleanupInactiveSessions(
      {
        activeSessions: this.#activeSessions,
        subscriptions: this.#subscriptions,
        sessionStorage: this.#sessionStorage,
        log: this.#log,
      },
      inactivityTimeoutMs,
    );
  }

  /**
   * validates that a session exists for the given context
   * @param context connection context containing the session id to validate
   * @returns resolves when validation succeeds
   * @throws {import('@coremcp/protocol').JsonRpcError} with RESOURCE_NOT_FOUND when session does not exist
   */
  public async validateSession(context: ConnectionContext): Promise<void> {
    return validateSessionExists(context, {
      activeSessions: this.#activeSessions,
      sessionStorage: this.#sessionStorage,
    });
  }

  /**
   * resumes an existing session or creates a new one
   * @param context connection context for the session
   * @returns the resumed or new session
   */
  async #resumeSession(context: ConnectionContext): Promise<Session> {
    return resumeSession(context, {
      activeSessions: this.#activeSessions,
      upcomingSessions: this.#upcomingSessions,
      subscriptions: this.#subscriptions,
      sessionStorage: this.#sessionStorage,
      log: this.#log,
    });
  }
}
