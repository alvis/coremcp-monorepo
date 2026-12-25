/* eslint-disable max-lines, jsdoc/require-param-description, jsdoc/require-returns */
/**
 * @file HTTP MCP connector with OAuth authentication and Server-Sent Events
 *
 * provides complete HTTP transport implementation for Model Context Protocol communication
 * with OAuth 2.0 authentication flows, Server-Sent Events for bi-directional messaging,
 * automatic reconnection, and comprehensive error handling
 *
 * Note: File exceeds 300 lines due to comprehensive OAuth 2.1 integration with proper
 * error handling, token refresh management, and SSE connection handling.
 */

import { McpConnector } from '@coremcp/client';
import {
  AuthorizationRequiredError,
  cancel,
  connect,
  disconnect,
  onMessage,
  resume,
  send,
} from '@coremcp/client/connector';

import {
  JsonRpcError,
  MCP_ERROR_CODES,
  STATELESS_PROTOCOL_VERSIONS,
} from '@coremcp/protocol';

import {
  HTTP_STATUS_METHOD_NOT_ALLOWED,
  HTTP_STATUS_UNAUTHORIZED,
  HTTP_STATUSES_UNAVAILABLE,
} from '#constants/http';
import { READY_TIMEOUT_MS } from '#constants/time';
import { OAuthSession } from '#oauth';
import { terminateSession } from '#session-termination';
import { settleWithin } from '#settling';

import { handleStream } from '#sse';
import { isStatelessRequest, StatelessExchange } from '#stateless/exchange';

import type { McpConnectorParams } from '@coremcp/client/connector';
import type {
  JsonifibleValue,
  JsonRpcMessage,
  RequestId,
} from '@coremcp/protocol';

import type { OAuthClientConfig, OAuthTokens, TokenStore } from '#oauth';

/** callback function for handling OAuth authorization flow with generated authorization URL */
export type OnAuth = (url: string) => Promise<void>;

/** configuration parameters for HTTP MCP connector with OAuth support */
export interface HttpMcpConnectorParams extends McpConnectorParams {
  // identity //
  /** human-readable identifier for server connection used in logging and debugging */
  name: string;

  /** base URL for MCP server HTTP endpoint supporting both POST and GET methods */
  url: string;

  /** OAuth client configuration for authorization flow with PKCE support */
  oauth: {
    // callbacks //
    /** callback function to handle OAuth authorization flow when challenged by server */
    onAuth: OnAuth;

    /** token store for managing OAuth tokens across multiple issuers */
    tokenStore: TokenStore;
  } & OAuthClientConfig;

  /** custom fetch implementation for HTTP requests (defaults to global fetch) */
  fetch?: typeof globalThis.fetch;

  /** HTTP headers to include with all requests to the MCP server */
  headers?: Record<string, string | undefined>;
}

/** how to send a message */
interface HttpRequestOptions {
  /** builds the headers for a request with the given access token */
  headers: (token?: string) => Headers | Record<string, string>;
  /** ends the connection when aborted */
  signal?: AbortSignal;
}

/**
 * HTTP transport implementation for MCP communication over JSON-RPC with Server-Sent Events
 *
 * establishes bi-directional communication using:
 * - outgoing messages: HTTP POST requests to MCP endpoint
 * - incoming messages: Server-Sent Events from MCP events endpoint
 *
 * supports OAuth authentication, custom fetch implementations,
 * and automatic connection management with proper error handling
 * @example
 * ```typescript
 * const connector = new HttpMcpConnector({
 *   name: 'my-server',
 *   url: 'https://api.example.com/mcp',
 *   onMessage: (msg) => processMessage(msg),
 *   onAuth: async (url) => openBrowser(url),
 *   oauth: {
 *     clientId: 'my-client',
 *     redirectUri: 'https://myapp.com/callback'
 *   }
 * });
 *
 * await connector.connect();
 * ```
 */
export class HttpMcpConnector extends McpConnector {
  /** Base URL for the MCP server endpoint */
  #url: string;
  /** Optional custom fetch implementation */
  #fetch: typeof globalThis.fetch;
  /** HTTP headers to include with requests */
  #headers: Record<string, string | undefined>;
  /** authorization the user has given so far */
  readonly #oauth: OAuthSession;
  /** Abort controller for managing SSE stream lifecycle */
  #abortController?: AbortController;
  /** MCP session ID assigned by server during initialization */
  #sessionId?: string;
  /** tracked stream handler promises for coordinated shutdown */
  #streamHandlers: Array<Promise<void>> = [];
  /** settles once the server is ready for requests, or is unlikely to be */
  #ready?: Promise<void>;
  /** marks the server as aware that this client is initialized */
  #markIntroduced?: () => void;
  /** exchanges requests with servers that need no session */
  readonly #exchange: StatelessExchange;

  /**
   * creates new HTTP MCP connector instance
   * @param params configuration parameters for HTTP transport
   */
  constructor(params: HttpMcpConnectorParams) {
    super({
      ...params,
      onConnect: () => {
        // only a session has a stream of its own for server messages
        if (!this.#isStateless) {
          void this.#onInitialized();
        }

        params.onConnect?.();
      },
    });

    this.#url = params.url;
    this.#fetch = params.fetch ?? fetch;
    this.#headers = { ...params.headers };
    this.#oauth = new OAuthSession({
      serverUrl: params.url,
      client: params.oauth,
      onAuth: params.oauth.onAuth,
      log: params.log,
    });
    this.#exchange = new StatelessExchange({
      post: async (message, { headers, signal }) =>
        this.#checkAuthorization(
          await this.#makeHttpRequest(message, {
            headers: (token) => this.#buildStatelessHeaders(headers, token),
            signal,
          }),
        ),
      onMessage: async (message) => this[onMessage](message),
      log: params.log,
    });
  }

  /** whether the server needs no session */
  get #isStateless(): boolean {
    return STATELESS_PROTOCOL_VERSIONS.some(
      (version) => version === this.info.protocolVersion,
    );
  }

  /**
   * sends a request to the server and waits for response
   * @template T the expected response type
   * @param request json-rpc request object
   * @returns promise resolving to response result
   */
  public override async sendRequest<T = unknown>(
    request: Parameters<McpConnector['sendRequest']>[0],
  ): Promise<T> {
    try {
      return await super.sendRequest<T>(request);
    } catch (error) {
      if (
        request.method !== 'tools/call' ||
        !(error instanceof JsonRpcError) ||
        error.code !== MCP_ERROR_CODES.HEADER_MISMATCH
      ) {
        throw error;
      }

      // the tool is unknown or has changed, so its headers have to be learned
      await this.listTools();

      return super.sendRequest<T>(request);
    }
  }

  /**
   * hands over the answer of the authorization server
   *
   * the whole URL is needed, since it tells which request the answer belongs to and who sent it.
   * @param responseUrl URL the user was redirected to after authorizing
   * @returns access and refresh tokens
   * @throws {import('#errors').ExternalError} when the answer cannot be trusted or the user did not authorize
   */
  public async submitAuthResponse(responseUrl: string): Promise<OAuthTokens> {
    const tokens = await this.#oauth.submitResponse(responseUrl);
    this[resume]();

    return tokens;
  }

  /** prepares for opening streams, the base class introduces the client afterwards */
  protected async [connect](): Promise<void> {
    // create abort controller for managing all streams in this connection
    this.#abortController = new AbortController();
  }

  /** closes HTTP transport, sends session termination, and cleans up SSE resources */
  protected async [disconnect](): Promise<void> {
    // 1. abort SSE streams first to stop reconnection attempts
    if (this.#abortController) {
      this.#abortController.abort(
        new Error(`Disconnected from ${this.info.name}`),
      );
      this.#abortController = undefined;
    }
    this.#markIntroduced?.();
    this.#markIntroduced = undefined;
    this.#ready = undefined;

    this.#exchange.close();

    // 2. wait for all stream handlers to settle
    await Promise.allSettled(this.#streamHandlers);
    this.#streamHandlers = [];

    // 3. send session termination after streams fully stopped
    // per REQUIREMENTS.md:21 (SHOULD requirement for graceful cleanup)
    if (this.#sessionId) {
      await terminateSession({
        sessionId: this.#sessionId,
        serverUrl: this.#url,
        token: await this.#oauth.getToken(),
        reason: 'graceful',
        sendNotification: true,
        fetch: this.#fetch,
      });
    }

    // 4. forget the session
    this.#sessionId = undefined;
  }

  /**
   * sends JSON-RPC message via HTTP POST
   * @param message message to send
   */
  protected async [send](message: JsonRpcMessage): Promise<void> {
    if (isStatelessRequest(message)) {
      await this.#exchange.send(message);

      return;
    }

    if (isRequest(message)) {
      // requests travel on connections of their own, so one sent right away
      // could arrive before the server knows the client is initialized, or
      // before it can send notifications and requests of its own
      const connection = this.#abortController;
      await this.#ready;

      // the id of the request may be in use again on a newer connection
      if (this.#abortController !== connection) {
        throw new Error(`Disconnected from ${this.info.name}`);
      }
    }

    const markIntroduced = this.#markIntroduced;
    const delivery = this.#deliver(message);
    if ('method' in message && message.method === 'notifications/initialized') {
      const settle = (): void => markIntroduced?.();
      void delivery.then(settle, settle);
    }

    await delivery;
  }

  /**
   * sends a message within the session and handles what the server answers
   * @param message message to send
   */
  async #deliver(message: JsonRpcMessage): Promise<void> {
    const response = await this.#checkAuthorization(
      await this.#makeHttpRequest(message, {
        headers: (token) => this.#buildRequestHeaders(token),
        // an answer that arrives later could reach the next connection, while
        // other messages are still worth delivering
        signal: isRequest(message) ? this.#abortController?.signal : undefined,
      }),
    );

    if (!response.ok) {
      await this.#handleHttpError(response);

      return;
    }

    await this.#processHttpResponse(response);
  }

  /**
   * gives up on a request
   * @param id id of the request to give up on
   * @param reason optional explanation, for servers with a session
   */
  protected override async [cancel](
    id: RequestId,
    reason?: string,
  ): Promise<void> {
    if (this.#isStateless) {
      this.#exchange.cancel(id); // the closed connection tells the server
    } else {
      await super[cancel](id, reason);
    }
  }

  /**
   * builds the headers of a request that needs no session
   *
   * protocol headers go last, since the server compares them with the body.
   * @param protocolHeaders headers repeating parts of the body
   * @param token access token, if there is one
   */
  #buildStatelessHeaders(
    protocolHeaders: Record<string, string>,
    token?: string,
  ): Headers {
    const headers = new Headers({
      Accept: 'application/json, text/event-stream',
      ...(token && { Authorization: `Bearer ${token}` }),
    });
    const values: Record<string, string | undefined> = {
      ...this.#headers,
      ...protocolHeaders,
      'Content-Type': 'application/json',
    };

    for (const [name, value] of Object.entries(values)) {
      if (value !== undefined) {
        headers.set(name, value);
      }
    }

    return headers;
  }

  /**
   * builds HTTP headers with authentication and MCP protocol headers
   * @param token
   */
  #buildRequestHeaders(token?: string): Record<string, string> {
    return {
      'Accept': 'text/event-stream, application/json',
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
      // Include MCP-Protocol-Version header after initialization per REQUIREMENTS.md:16
      ...(this.info.protocolVersion && {
        'MCP-Protocol-Version': this.info.protocolVersion,
      }),
      // Include MCP-Session-ID header if assigned by server per REQUIREMENTS.md:17
      ...(this.#sessionId && { 'Mcp-Session-Id': this.#sessionId }),
      ...this.#headers,
    };
  }

  /**
   * makes HTTP POST request with proper headers
   * @param message
   * @param options
   */
  async #makeHttpRequest(
    message: JsonRpcMessage,
    options: HttpRequestOptions,
  ): Promise<Response> {
    const post = async (token?: string): Promise<Response> =>
      this.#fetch(this.#url, {
        method: 'POST',
        headers: options.headers(token),
        body: JSON.stringify(message),
        signal: options.signal,
      });

    const token = await this.#oauth.getToken();
    const response = await post(token);

    if (response.status !== HTTP_STATUS_UNAUTHORIZED) {
      return response;
    }

    // the token may have been replaced while the request was on its way
    const newToken = await this.#oauth.getToken();

    return newToken && newToken !== token ? post(newToken) : response;
  }

  /**
   * asks the user to authorize when the server demands it
   * @param response
   * @throws {AuthorizationRequiredError} when the user has to authorize before the request can succeed
   */
  async #checkAuthorization(response: Response): Promise<Response> {
    // a server may leave its metadata to be found at the well-known location
    const authHeader =
      response.headers.get('WWW-Authenticate') ??
      (response.status === HTTP_STATUS_UNAUTHORIZED ? 'Bearer' : undefined);

    if (response.ok || !authHeader) {
      return response;
    }

    try {
      await this.#oauth.handleChallenge(authHeader);
    } catch (error) {
      throw new AuthorizationRequiredError(
        `${this.info.name} requires authorization: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }

    throw new AuthorizationRequiredError(
      `${this.info.name} requires authorization`,
    );
  }

  /**
   * handles HTTP errors that are not about authorization
   * @param response
   */
  async #handleHttpError(response: Response): Promise<void> {
    // handle non-authentication HTTP errors by throwing so the error
    // propagates to the caller and the request promise is properly rejected
    const body = await response.text();

    throw new Error(
      `HTTP ${response.status} ${response.statusText}: ${JSON.stringify(body)}`,
    );
  }

  /**
   * processes successful response based on content type (JSON or SSE)
   * @param response
   */
  async #processHttpResponse(response: Response): Promise<void> {
    // extract session ID from response header if present (provided during initialization)
    // per REQUIREMENTS.md:17, server MAY assign session ID via Mcp-Session-Id header
    const sessionIdHeader = response.headers.get('Mcp-Session-Id');
    if (sessionIdHeader && !this.#sessionId) {
      this.#sessionId = sessionIdHeader;
      this.info.log?.('info', 'Session ID assigned by server', {
        sessionId: this.#sessionId,
      });
    }

    const contentType = response.headers.get('Content-Type');

    if (contentType?.includes('application/json')) {
      // handle the message via the connector super class
      await this[onMessage]((await response.json()) as JsonRpcMessage);
    } else if (contentType?.includes('text/event-stream')) {
      const streamPromise = handleStream({
        getStream: async ({ attempt, lastEventId, abortSignal }) => {
          if (!attempt) {
            return response.body;
          }

          // without an event to resume after, this would open a second stream
          // for the messages that the event stream receives already
          return lastEventId === undefined
            ? null
            : this.connectToStream(lastEventId, abortSignal);
        },
        onMessage: this[onMessage].bind(this),
        abortSignal: this.#abortController?.signal,
      });
      this.#streamHandlers.push(streamPromise);
    }
  }

  /**
   * establishes SSE connection for receiving messages
   * @param lastEventId event to resume after
   * @param signal closes the connection once aborted
   * @returns the stream, or null when there is no point in trying again
   * @throws {Error} when the server is unavailable for now
   */
  private async connectToStream(
    lastEventId: string | undefined,
    signal: AbortSignal,
  ): Promise<ReadableStream | null> {
    const token = await this.#oauth.getToken();
    const response = await this.#fetch(this.#url, {
      method: 'GET',
      signal,
      headers: {
        Accept: 'text/event-stream',
        ...(token && { Authorization: `Bearer ${token}` }),
        // Include MCP-Protocol-Version header after initialization per REQUIREMENTS.md:16
        ...(this.info.protocolVersion && {
          'MCP-Protocol-Version': this.info.protocolVersion,
        }),
        // Include MCP-Session-ID header if assigned by server per REQUIREMENTS.md:17
        ...(this.#sessionId && { 'Mcp-Session-Id': this.#sessionId }),
        ...this.#headers,
        ...(lastEventId && { 'Last-Event-Id': lastEventId }),
      },
    });

    if (response.ok) {
      if (response.headers.get('Content-Type')?.includes('text/event-stream')) {
        return response.body;
      }

      this.info.log?.('warn', 'Server does not answer with an event stream');
      await response.body?.cancel();

      return null;
    }

    if (HTTP_STATUSES_UNAVAILABLE.includes(response.status)) {
      // the server is likely to be back soon, for example after a restart
      await response.body?.cancel();
      throw new Error(`Server is unavailable: HTTP ${response.status}`);
    }

    const authHeader = response.headers.get('WWW-Authenticate');
    if (authHeader) {
      // a failure has been logged, and there is no request to report it to
      void this.#oauth.handleChallenge(authHeader).catch(() => undefined);
    } else if (response.status === HTTP_STATUS_METHOD_NOT_ALLOWED) {
      // server doesn't support GET for streaming
      this.info.log?.(
        'warn',
        'Server does not support GET method for streaming',
        {
          status: response.status,
        },
      );
    } else {
      // other HTTP errors
      this.info.log?.('error', 'Stream connection failed', {
        status: response.status,
        message: response.statusText,
        body: response.headers.get('Content-Type')?.includes('application/json')
          ? ((await response.json()) as JsonifibleValue)
          : await response.text(),
      });
    }

    return null;
  }

  /** sets up event stream after connection established */
  async #onInitialized(): Promise<void> {
    const streamOpened = Promise.withResolvers<void>();
    const introduced = Promise.withResolvers<void>();
    this.#markIntroduced = introduced.resolve;
    this.#ready = settleWithin(
      [streamOpened.promise, introduced.promise],
      READY_TIMEOUT_MS,
    );

    // establish event stream for server messages
    const streamPromise = handleStream({
      getStream: async ({ lastEventId, abortSignal }) => {
        try {
          return await this.connectToStream(lastEventId, abortSignal);
        } finally {
          streamOpened.resolve();
        }
      },
      onMessage: this[onMessage].bind(this),
      abortSignal: this.#abortController?.signal,
      isPersistent: true,
    });
    void streamPromise.then(streamOpened.resolve, streamOpened.resolve);
    this.#streamHandlers.push(streamPromise);
  }
}

/**
 * tells whether the server has to answer a message
 * @param message message to send
 */
function isRequest(message: JsonRpcMessage): boolean {
  return 'method' in message && message.id !== undefined;
}
/* eslint-enable max-lines, jsdoc/require-param-description, jsdoc/require-returns */
