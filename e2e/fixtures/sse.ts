/** reader for the server-sent events of the streamable HTTP transport */

import type { RequestId } from '@coremcp/protocol';

/** JSON-RPC request received via SSE stream */
export interface JsonRpcStreamRequest {
  /** JSON-RPC version identifier */
  jsonrpc: string;
  /** request identifier */
  id: RequestId;
  /** method name */
  method: string;
  /** optional parameters */
  params?: Record<string, unknown>;
}

/** timeout for waiting for SSE events in milliseconds */
const SSE_EVENT_TIMEOUT_MS = 10_000;

/** name of the field that carries the message of an event */
const DATA_FIELD = 'data:';

/**
 * reads a stream until the server sends a JSON-RPC request on it
 * @param stream readable stream from the SSE connection
 * @returns first request on the stream, skipping any other message
 * @throws {Error} when the stream ends, or stays silent for too long
 */
export async function readSseRequest(
  stream: ReadableStream<Uint8Array>,
): Promise<JsonRpcStreamRequest> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const { promise: timedOut, reject } = Promise.withResolvers<never>();
  const timeout = setTimeout(() => {
    reject(new Error('SSE event timeout'));
  }, SSE_EVENT_TIMEOUT_MS);

  const readChunk = async (): ReturnType<typeof reader.read> =>
    Promise.race([reader.read(), timedOut]);

  let incomplete = '';

  try {
    let chunk = await readChunk();

    while (!chunk.done) {
      const text = decoder.decode(chunk.value, { stream: true });
      // events are separated by an empty line
      const events = `${incomplete}${text}`.split('\n\n');
      incomplete = events.pop() ?? '';

      const request = events
        .map((event) => parseRequest(event))
        .find((candidate) => candidate !== null);

      if (request) {
        return request;
      }

      chunk = await readChunk();
    }

    throw new Error('SSE stream ended without receiving a request');
  } finally {
    clearTimeout(timeout);
    // a stream that failed cannot be cancelled either
    void reader.cancel().catch(() => undefined);
  }
}

/**
 * parses the request that an event carries
 * @param event text of one event
 * @returns request, or null for any other event
 */
function parseRequest(event: string): JsonRpcStreamRequest | null {
  const data = event
    .split('\n')
    .filter((line) => line.startsWith(DATA_FIELD))
    .map((line) => line.slice(DATA_FIELD.length).trimStart())
    .join('');

  try {
    const message = JSON.parse(data) as Partial<JsonRpcStreamRequest>;

    return message.method && message.id !== undefined
      ? (message as JsonRpcStreamRequest)
      : null;
  } catch {
    // skip events without a JSON message
    return null;
  }
}
