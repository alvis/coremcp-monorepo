/**
 * answers requests that carry their own metadata instead of a session
 * @module
 * @see https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning
 */

import { jsonifyError } from '@coremcp/core';
import {
  getVersionedValidators,
  JSONRPC_VERSION,
  JsonRpcError,
  MCP_ERROR_CODES,
  META_KEYS,
  SUPPORTED_PROTOCOL_VERSIONS,
} from '@coremcp/protocol';

import { methodToHandlerMap } from '#handlers';
import { validateRequest } from '#utilities';

import { createStatelessError } from './error';
import { getStatelessRequest, readRequestMetadata } from './metadata';
import { createRequestSession } from './request-session';
import { finalizeResult } from './result';
import { selectSupported, SubscriptionHub } from './subscription-hub';
import { lookupTool } from './tool-lookup';

import type { Log } from '@coremcp/core';
import type {
  CacheHint,
  CancelledNotification,
  JsonRpcMessage,
  JsonRpcRequestEnvelope,
  JsonRpcResultData,
  RequestId,
  SubscriptionFilter,
  Tool,
} from '@coremcp/protocol';

import type { ServerProfile } from '#profile';
import type {
  ConnectionContext,
  RequestContext,
  ServerRequestHandler,
} from '#types';

import type { RequestMetadata } from './metadata';

/** methods handlers still answer without a session */
const HANDLED_METHODS: ReadonlySet<string> = new Set([
  'tools/list',
  'tools/call',
  'prompts/list',
  'prompts/get',
  'resources/list',
  'resources/templates/list',
  'resources/read',
  'completion/complete',
]);

/** server parts requests are answered with */
export interface StatelessDispatcherOptions {
  /** what the server offers to every client */
  profile: ServerProfile;
  /** handlers answering each method */
  handlers: ServerRequestHandler;
  /** caching hint for results that describe the server */
  cacheHint?: CacheHint;
  /** optional logger for operation tracing */
  log?: Log;
}

/** request being answered and the connection it arrived on */
interface Exchange {
  /** request to answer */
  message: JsonRpcRequestEnvelope;
  /** connection the request arrived on */
  context: ConnectionContext;
  /** what the request says about itself and its client */
  metadata: RequestMetadata;
  /** aborted when the client no longer wants the response */
  signal: AbortSignal;
  /** aborted when the server ends its streams */
  closing: AbortSignal;
}

/** answers requests that carry their own metadata instead of a session */
export class StatelessDispatcher {
  /** streams opened by clients to learn about changes */
  public readonly subscriptions = new SubscriptionHub();
  #profile: ServerProfile;
  #handlers: ServerRequestHandler;
  #cacheHint?: CacheHint;
  #log?: Log;
  /** requests being answered, by the channel and id they arrived with */
  #activeRequests = new Map<string, AbortController>();
  /** open streams, which end with a response of their own */
  #streams = new Set<Promise<void>>();

  /**
   * creates a dispatcher for one server
   * @param options server parts requests are answered with
   */
  constructor(options: StatelessDispatcherOptions) {
    const { profile, handlers, cacheHint, log } = options;
    // tasks became an extension of another shape, which is not offered here
    const { tasks: _tasks, ...capabilities } = profile.capabilities;

    this.#profile = { ...profile, capabilities };
    this.#handlers = handlers;
    this.#cacheHint = cacheHint;
    this.#log = log;
  }

  /** number of requests being answered, open streams included */
  public get pendingRequests(): number {
    return this.#activeRequests.size;
  }

  /**
   * handles a message, unless it belongs to a session
   * @param message message received from the client
   * @param context connection the message arrived on
   * @returns whether the message needs no further handling
   */
  public async accept(
    message: JsonRpcMessage,
    context: ConnectionContext,
  ): Promise<boolean> {
    const request = getStatelessRequest(message);

    if (!request) {
      return this.#cancel(message, context);
    }

    const exchange = this.#process(request, context);

    if (request.method === 'subscriptions/listen') {
      this.#streams.add(exchange);
      void exchange
        .catch(() => undefined)
        .finally(() => this.#streams.delete(exchange));
    }

    await exchange;

    return true;
  }

  /**
   * finds the definition of the tool a request calls
   * @param message tool call received from the client
   * @param context connection the request arrived on
   * @returns definition as clients see it, undefined when there is no such tool
   */
  public async findTool(
    message: JsonRpcRequestEnvelope,
    context: ConnectionContext,
  ): Promise<Tool | undefined> {
    const { name } = message.params as { name?: string };
    const handlerContext = this.#createHandlerContext({
      message,
      metadata: readRequestMetadata(message),
      signal: context.abortSignal,
      // the client did not ask for this list, so it hears nothing about it
      context: { ...context, write: async () => undefined },
    });

    return lookupTool(name, async (cursor) =>
      this.#handlers.listTools({ cursor }, handlerContext),
    );
  }

  /** ends open streams and waits until their clients have been told */
  public async close(): Promise<void> {
    this.subscriptions.close();

    await Promise.allSettled(this.#streams);
  }

  /**
   * answers one request from its validation to its response
   * @param message request to answer
   * @param context connection the request arrived on
   */
  async #process(
    message: JsonRpcRequestEnvelope,
    context: ConnectionContext,
  ): Promise<void> {
    const key = createKey(context.channelId, message.id);
    const controller = new AbortController();
    const signal = AbortSignal.any([context.abortSignal, controller.signal]);
    const { closing } = this.subscriptions;
    const outlet = { isOpen: true };
    // a request gets no further messages once it is cancelled or answered
    const write = async (outbound: JsonRpcMessage): Promise<void> =>
      signal.aborted || !outlet.isOpen ? undefined : context.write(outbound);
    const respond = async (response: JsonRpcMessage): Promise<void> => {
      const written = write(response);
      outlet.isOpen = false;

      try {
        await written;
      } catch (exception) {
        outlet.isOpen = true; // an error can still take its place
        throw exception;
      }
    };

    this.#activeRequests.set(key, controller);
    this.#log?.('debug', `processing stateless request: ${message.method}`, {
      messageId: message.id,
    });

    try {
      const result = await this.#answer({
        message,
        context: { ...context, write },
        metadata: readRequestMetadata(message),
        signal,
        closing,
      });

      await respond({ jsonrpc: JSONRPC_VERSION, id: message.id, result });
    } catch (exception) {
      if (signal.aborted) {
        this.#log?.('debug', 'stateless request was cancelled', {
          id: message.id,
          method: message.method,
        });

        return;
      }

      this.#log?.('error', 'failed to handle stateless request', {
        id: message.id,
        method: message.method,
        error: jsonifyError(exception),
      });

      await respond(createStatelessError(message.id, exception));
    } finally {
      if (this.#activeRequests.get(key) === controller) {
        this.#activeRequests.delete(key);
      }
    }
  }

  /**
   * stops answering a request, if that is what a message asks for
   * @param message message received from the client
   * @param context connection the message arrived on
   * @returns whether the message needs no further handling
   */
  #cancel(message: JsonRpcMessage, context: ConnectionContext): boolean {
    if (message.method !== 'notifications/cancelled') {
      return false;
    }

    // nothing has checked the parameters of the notification yet
    const requestId = (
      message.params as Partial<CancelledNotification['params']> | undefined
    )?.requestId;
    const controller =
      requestId === undefined
        ? undefined
        : this.#activeRequests.get(createKey(context.channelId, requestId));

    controller?.abort();

    // a cancellation may cross the response on its way, and without a session
    // there is nothing else it could be about
    return controller !== undefined || context.sessionId === undefined;
  }

  /**
   * produces the result of a request
   * @param exchange request being answered and its connection
   * @returns result ready to be sent
   */
  async #answer(exchange: Exchange): Promise<JsonRpcResultData> {
    const { message, metadata } = exchange;

    return finalizeResult(await this.#route(exchange), {
      method: message.method,
      clientCapabilities: metadata.clientCapabilities,
      serverInfo: this.#profile.serverInfo,
      cacheHint: this.#cacheHint,
    });
  }

  /**
   * routes a request to whatever answers its method
   * @param exchange request being answered and its connection
   * @returns result without the fields common to all results
   */
  async #route(exchange: Exchange): Promise<JsonRpcResultData> {
    const { message, metadata } = exchange;
    const { requests } = await getVersionedValidators(metadata.protocolVersion);

    // a handler waiting for the abort event would otherwise have missed it
    exchange.signal.throwIfAborted();

    switch (message.method) {
      case 'server/discover':
        validateRequest(requests['server/discover'], message);

        return this.#describe();
      case 'subscriptions/listen': {
        const { params } = validateRequest(
          requests['subscriptions/listen'],
          message,
        );

        await this.#listen(exchange, params.notifications);

        // only reaches the client when the server ended the stream, as
        // nothing is written once the client has cancelled
        return { _meta: { [META_KEYS.SUBSCRIPTION_ID]: message.id } };
      }
      default: {
        const handle = this.#findHandler(message.method);
        const verify = requests[message.method];

        if (!(handle && verify)) {
          throw new JsonRpcError({
            code: MCP_ERROR_CODES.METHOD_NOT_FOUND,
            message: `Method not found: ${message.method}`,
          });
        }

        const { params } = validateRequest(verify, message);

        return handle(params, this.#createHandlerContext(exchange));
      }
    }
  }

  /**
   * sends changes until either side ends the stream
   *
   * the handlers of the server decide about each resource, as they do for
   * subscriptions within a session.
   * @param exchange request opening the stream and its connection
   * @param requested notifications the client asked for
   */
  async #listen(
    exchange: Exchange,
    requested: SubscriptionFilter,
  ): Promise<void> {
    const { message, signal, closing, context } = exchange;
    const { resourceSubscriptions = [], ...lists } = selectSupported(
      requested,
      this.#profile.capabilities,
    );
    const createSilentContext = (abort: AbortSignal): RequestContext =>
      this.#createHandlerContext({
        ...exchange,
        signal: abort,
        // nothing may go out ahead of the acknowledgement or after the response
        context: { ...context, write: async () => undefined },
      });
    const subscribing = createSilentContext(AbortSignal.any([signal, closing]));
    const subscribed: string[] = [];

    try {
      await Promise.all(
        [...new Set(resourceSubscriptions)].map(async (uri) => {
          try {
            await this.#handlers.subscribe({ uri }, subscribing);
            subscribed.push(uri);
          } catch (exception) {
            this.#log?.('info', `refused to subscribe to ${uri}`, {
              id: message.id,
              error: jsonifyError(exception),
            });
          }
        }),
      );

      await this.subscriptions.listen({
        id: message.id,
        filter: {
          ...lists,
          ...(subscribed.length > 0 && { resourceSubscriptions: subscribed }),
        },
        signal,
        closing,
        write: context.write,
      });
    } finally {
      // the client need not wait for this, nor can it cancel it any more
      const unsubscribing = createSilentContext(new AbortController().signal);

      for (const uri of subscribed) {
        this.#handlers
          .unsubscribe({ uri }, unsubscribing)
          .catch((exception: unknown) => {
            this.#log?.('error', `failed to unsubscribe from ${uri}`, {
              id: message.id,
              error: jsonifyError(exception),
            });
          });
      }
    }
  }

  /**
   * describes the server to a client that has not used it yet
   * @returns versions, capabilities and instructions of the server
   */
  #describe(): JsonRpcResultData {
    const { capabilities, instructions } = this.#profile;

    return {
      supportedVersions: [...SUPPORTED_PROTOCOL_VERSIONS],
      capabilities,
      instructions,
    };
  }

  /**
   * finds the handler answering a method
   * @param method method named by the client
   * @returns handler, if the method exists without a session
   */
  #findHandler(method: string): ServerRequestHandler[string] {
    return HANDLED_METHODS.has(method)
      ? this.#handlers[methodToHandlerMap[method]!]
      : undefined;
  }

  /**
   * creates what a handler learns about the request it answers
   * @param exchange request being answered and its connection
   * @returns context with a session that ends with the response
   */
  #createHandlerContext(exchange: Omit<Exchange, 'closing'>): RequestContext {
    const { context, metadata, signal } = exchange;

    return {
      abort: signal,
      channelId: context.channelId,
      session: createRequestSession({
        metadata,
        profile: this.#profile,
        userId: context.userId,
        write: context.write,
        log: this.#log,
      }),
    };
  }
}

/**
 * identifies a request, as ids are only unique within a channel
 * @param channelId channel the request arrived on
 * @param requestId id chosen by the client, where 1 and "1" differ
 * @returns key to keep the request under
 */
function createKey(channelId: string, requestId: RequestId): string {
  return JSON.stringify([channelId, requestId]);
}
