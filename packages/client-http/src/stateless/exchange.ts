/**
 * requests that each stand on their own, as of 2026-07-28
 * @module
 * @see https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http
 */

import {
  encodeHeaderValue,
  getRequestName,
  JsonRpcError,
  META_KEYS,
  REQUEST_HEADERS,
} from '@coremcp/protocol';

import { processSSEStream } from '#sse';
import { ToolHeaders } from '#stateless/tool-headers';

import type { Log } from '@coremcp/core';
import type {
  JsonRpcErrorData,
  JsonRpcMessage,
  JsonRpcRequestEnvelope,
  RequestId,
} from '@coremcp/protocol';

/** what exchanging requests depends on */
export interface StatelessExchangeContext {
  /** posts a request, taking care of authorization */
  post: (
    message: JsonRpcRequestEnvelope,
    options: { headers: Record<string, string>; signal: AbortSignal },
  ) => Promise<Response>;
  /** receives every message from the server */
  onMessage: (message: JsonRpcMessage) => Promise<void>;
  /** optional logger for debugging */
  log?: Log;
}

/**
 * picks out requests that carry their own metadata instead of a session
 * @param message message about to be sent
 * @returns true when the message is such a request
 */
export function isStatelessRequest(
  message: JsonRpcMessage,
): message is JsonRpcRequestEnvelope {
  return (
    message.id !== undefined &&
    message.method !== undefined &&
    message.params?._meta?.[META_KEYS.PROTOCOL_VERSION] !== undefined
  );
}

/** posts requests and delivers what the server returns for each */
export class StatelessExchange {
  readonly #context: StatelessExchangeContext;
  readonly #tools: ToolHeaders;
  /** ends the connection of each request still waiting for its response */
  readonly #inFlight = new Map<RequestId, AbortController>();

  /**
   * prepares exchanging requests
   * @param context how to reach the server and where its messages go
   */
  constructor(context: StatelessExchangeContext) {
    this.#context = context;
    this.#tools = new ToolHeaders(context.log);
  }

  /**
   * sends a request and stays until its response has arrived
   * @param request request with its metadata
   * @throws {Error} when the server refuses the request or hangs up without a response
   */
  public async send(request: JsonRpcRequestEnvelope): Promise<void> {
    const controller = new AbortController();
    this.#inFlight.set(request.id, controller);

    try {
      const response = await this.#context.post(request, {
        headers: this.#createHeaders(request),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw await readFailure(response);
      }

      await this.#receive(request, response, controller.signal);
    } finally {
      this.#inFlight.delete(request.id);
    }
  }

  /**
   * gives up on a request, which the server learns from the closed connection
   * @param id id of the request
   */
  public cancel(id: RequestId): void {
    this.#inFlight.get(id)?.abort();
  }

  /** gives up on every request */
  public close(): void {
    for (const controller of this.#inFlight.values()) {
      controller.abort();
    }
  }

  /**
   * repeats parts of a request in headers, so that proxies need not read bodies
   * @param request request about to be sent
   * @returns headers by name
   */
  #createHeaders(request: JsonRpcRequestEnvelope): Record<string, string> {
    const { method, params } = request;
    const name = getRequestName(method, params);

    return {
      [REQUEST_HEADERS.PROTOCOL_VERSION]: String(
        params?._meta?.[META_KEYS.PROTOCOL_VERSION],
      ),
      [REQUEST_HEADERS.METHOD]: method,
      ...(name !== undefined && {
        [REQUEST_HEADERS.NAME]: encodeHeaderValue(name),
      }),
      ...(method === 'tools/call' &&
        Object.fromEntries(this.#tools.collect(params))),
    };
  }

  /**
   * delivers everything the server returns for a request
   * @param request request being answered
   * @param response successful response to the request
   * @param signal aborts once the client gives up on the request
   * @throws {Error} when the response to the request is missing
   */
  async #receive(
    request: JsonRpcRequestEnvelope,
    response: Response,
    signal: AbortSignal,
  ): Promise<void> {
    const progress = { isAnswered: false, delivery: Promise.resolve() };

    const deliver = async (message: JsonRpcMessage): Promise<void> => {
      progress.isAnswered ||=
        message.method === undefined && message.id === request.id;
      await this.#context.onMessage(
        request.method === 'tools/list' && message.result
          ? { ...message, result: this.#tools.learn(message.result) }
          : message,
      );
    };

    const contentType = response.headers.get('Content-Type') ?? '';

    if (contentType.includes('text/event-stream') && response.body) {
      await processSSEStream({
        stream: response.body,
        metadata: { eventCount: 0 },
        onMessage: (message) => {
          const { delivery } = progress;
          progress.delivery = delivery.then(async () => deliver(message));
          // the request fails with it below, once the stream has ended
          progress.delivery.catch(() => undefined);
        },
        log: (...entry) => {
          // hanging up on purpose is no reason to warn anybody
          if (!signal.aborted) {
            this.#context.log?.(...entry);
          }
        },
      });
      await progress.delivery;
    } else if (contentType.includes('application/json')) {
      await deliver((await response.json()) as JsonRpcMessage);
    }

    if (!progress.isAnswered) {
      throw new Error(`Server ended ${request.method} without a response`);
    }
  }
}

/**
 * finds out why the server refused a request
 * @param response unsuccessful response
 * @returns error of the server, or one naming the status when it sent none
 */
async function readFailure(response: Response): Promise<Error> {
  const body = await response.text();

  try {
    const { error } = JSON.parse(body) as { error?: Partial<JsonRpcErrorData> };

    if (typeof error?.code === 'number' && typeof error.message === 'string') {
      return new JsonRpcError(error as JsonRpcErrorData);
    }
  } catch {
    // not json, so the status has to do
  }

  return new Error(
    `HTTP ${response.status} ${response.statusText}: ${JSON.stringify(body)}`,
  );
}
