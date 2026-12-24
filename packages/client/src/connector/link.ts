/**
 * conversation with one server, whichever way its requests have to be made
 * @module
 */

import {
  JSONRPC_VERSION,
  LATEST_SESSION_PROTOCOL_VERSION,
} from '@coremcp/protocol';

import { rejectServerRequest } from '#connector/lifecycle';
import { createMessageHandlers } from '#message-handlers';
import { RequestManager } from '#request-manager';
import { negotiateConnection } from '#stateless/negotiation';
import { StatelessPeer } from '#stateless/peer';

import type {
  CancelledNotification,
  InitializeResult,
  JsonRpcMessage,
  JsonRpcNotificationData,
  JsonRpcRequestEnvelope,
  RequestId,
} from '@coremcp/protocol';

import type { MessageHandlers } from '#message-handlers';
import type { OutgoingRequest } from '#stateless/input';
import type { PendingExchange } from '#stateless/subscription';

import type { McpConnectorParams } from '#types';

/** id of the request opening a session, so that later requests count from 1 */
const INITIALIZE_ID = 0;

/** milliseconds a server gets to answer discovery before a session is tried */
const DEFAULT_DISCOVERY_TIMEOUT = 10_000;

/** transport functions a link talks through */
export interface LinkTransport {
  /** delivers a message to the server */
  send: (message: JsonRpcMessage) => Promise<void>;
  /** tells the server that a request is no longer needed */
  cancel: (id: RequestId, reason?: string) => Promise<void>;
}

/** exchanges messages with a server over one open transport, not to be reused after closing */
export class ServerLink {
  readonly #params: McpConnectorParams;
  readonly #transport: LinkTransport;
  /** requests waiting for an answer */
  readonly #requests = new RequestManager();
  readonly #handlers: MessageHandlers;
  /** present while requests go without a session */
  #peer?: StatelessPeer;
  /** aborts when the link closes */
  readonly #closing = new AbortController();
  /** whether a session may work out where discovery made the server go away */
  #canRetryWithSession = false;

  /**
   * prepares a conversation without starting it
   * @param params configuration of the connector
   * @param transport functions to talk through
   */
  constructor(params: McpConnectorParams, transport: LinkTransport) {
    this.#params = params;
    this.#transport = transport;
    this.#handlers = createMessageHandlers({
      requestManager: this.#requests,
      log: params.log,
      onRequest: params.onRequest ?? rejectServerRequest,
      onNotification: async (notification) => {
        if (!this.#peer?.receive(notification)) {
          await params.onNotification?.(notification);
        }
      },
      send: transport.send,
    });
  }

  /** whether the server went away in a way that calls for a session instead */
  public get canRetryWithSession(): boolean {
    return this.#canRetryWithSession;
  }

  /**
   * introduces the client to the server
   * @returns what the server reported about itself
   */
  public async open(): Promise<InitializeResult> {
    const { protocol = 'auto', discoveryTimeout = DEFAULT_DISCOVERY_TIMEOUT } =
      this.#params;
    const peer = this.#createPeer();
    this.#closing.signal.throwIfAborted();

    const { server, isStateless } = await negotiateConnection({
      mode: protocol,
      timeout: discoveryTimeout,
      signal: this.#closing.signal,
      discover: async () => peer.discover(),
      initialize: async () => this.#initialize(),
    });

    this.#peer = isStateless ? peer : undefined;

    return server;
  }

  /**
   * tells the server that the client is ready
   * @param server what the server reported about itself
   */
  public async start(server: InitializeResult): Promise<void> {
    if (this.#peer) {
      await this.#peer.watchLists(server.capabilities);
    } else {
      await this.notify('notifications/initialized');
    }
  }

  /**
   * sends a request and waits for its result
   * @template T the expected result type
   * @param request request to send
   * @returns result of the request
   */
  public async request<T>(request: OutgoingRequest): Promise<T> {
    return this.#peer
      ? (this.#peer.sendRequest(request) as Promise<T>)
      : this.#send<T>(request).result;
  }

  /**
   * sends a notification
   * @param method notification method name
   * @param params details of the notification
   */
  public async notify(
    method: `notifications/${string}`,
    params?: JsonRpcNotificationData,
  ): Promise<void> {
    const message: JsonRpcMessage = {
      jsonrpc: JSONRPC_VERSION,
      method,
      params,
    };

    if (!this.#peer) {
      this.#params.log?.(
        'debug',
        'sending a notification to the server',
        message,
      );
      await this.#transport.send(message);
    } else if (method === 'notifications/cancelled') {
      const { requestId, reason } = params as CancelledNotification['params'];
      await this.#transport.cancel(requestId, reason);
    } else {
      // without a session, no other notification means anything to a server
      this.#params.log?.('debug', 'skipping a notification', message);
    }
  }

  /**
   * takes in a message from the server
   * @param message message received over the transport
   */
  public async receive(message: JsonRpcMessage): Promise<void> {
    if (message.error) {
      this.#handlers.handleError(message);
    } else if (message.id !== undefined) {
      if (message.result) {
        this.#handlers.handleSuccess(message);
      } else {
        await this.#handlers.handleRequest(message);
      }
    } else {
      this.#handlers.handleNotification(message);
    }
  }

  /** picks up what had to wait until the user authorized */
  public resume(): void {
    this.#peer?.resume();
  }

  /**
   * ends the conversation after the server went away by itself
   * @param reason passed to whoever still waits for an answer
   */
  public lose(reason: Error): void {
    const { protocol = 'auto' } = this.#params;
    this.#canRetryWithSession = protocol === 'auto';
    this.close(reason);
  }

  /**
   * ends the conversation
   * @param reason passed to whoever still waits for an answer
   */
  public close(reason: Error): void {
    this.#closing.abort(reason);
    this.#peer?.close();
    this.#peer = undefined;
    this.#requests.rejectAll(reason);
  }

  /**
   * creates the counterpart for requests without a session
   * @returns counterpart that has not contacted the server yet
   */
  #createPeer(): StatelessPeer {
    const { name, clientInfo, capabilities, onNotification, log } =
      this.#params;

    return new StatelessPeer({
      name,
      clientInfo,
      capabilities,
      send: (request) => this.#send(request),
      cancel: async (id, reason) => {
        this.#requests.rejectRequest(id, new Error('Request cancelled'));
        await this.#transport.cancel(id, reason);
      },
      onRequest: this.#params.onRequest ?? rejectServerRequest,
      onNotification,
      log,
    });
  }

  /**
   * opens a session
   * @returns what the server reported about itself
   */
  async #initialize(): Promise<InitializeResult> {
    const { clientInfo, capabilities } = this.#params;
    const method = 'initialize';
    const result = this.#requests.registerRequest<InitializeResult>(
      INITIALIZE_ID,
      method,
    );

    this.#deliver({
      jsonrpc: JSONRPC_VERSION,
      id: INITIALIZE_ID,
      method,
      params: {
        protocolVersion: LATEST_SESSION_PROTOCOL_VERSION,
        clientInfo,
        capabilities,
      },
    });

    return result;
  }

  /**
   * sends a request under a new id
   * @template T the expected result type
   * @param request request to send
   * @returns id and pending result of the request
   */
  #send<T>(request: OutgoingRequest): PendingExchange<T> {
    const { id, message, promise } = this.#requests.createRequest<T>(
      request.method,
      request.params,
    );
    this.#deliver(message);

    return { id, result: promise };
  }

  /**
   * hands a request to the transport, failing the request when that fails
   * @param message request already waiting for its answer
   */
  #deliver(message: JsonRpcRequestEnvelope): void {
    this.#params.log?.('debug', 'sending a request to the server', message);
    this.#transport.send(message).catch((error: unknown) => {
      this.#requests.rejectRequest(
        message.id,
        error instanceof Error ? error : new Error(String(error)),
      );
    });
  }
}
