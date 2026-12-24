/**
 * minimal JSON-RPC client using fetch() for streamable HTTP transport
 *
 * provides low-level MCP communication without the SDK connector layer,
 * enabling tests that verify raw protocol behavior, session management,
 * and task lifecycle over HTTP.
 */

import {
  JSONRPC_VERSION,
  LATEST_SESSION_PROTOCOL_VERSION,
} from '@coremcp/protocol';

import { CLIENT_INFO } from './index';
import { buildMessage, unwrapResult } from './raw-message';

import type { RequestId } from '@coremcp/protocol';

import type { JsonRpcResponseMessage } from './raw-message';

// TYPES //

/** raw HTTP response returned by sendRawMessage */
export interface RawHttpResponse {
  /** HTTP status code */
  status: number;
  /** headers, of which tests read the session and the content type */
  headers: Headers;
  /** raw response body text */
  body: string;
}

// CONSTANTS //

/** content type header for JSON-RPC messages */
const JSON_CONTENT_TYPE = 'application/json';

/** accept header for SSE streams */
const SSE_ACCEPT = 'text/event-stream';

/** session header name used by MCP streamable HTTP transport */
const SESSION_HEADER = 'Mcp-Session-Id';

/** start of the line that carries the message of an SSE event */
const SSE_DATA_PREFIX = 'data: ';

// SESSION //

/** raw HTTP MCP session for low-level protocol testing */
export class RawHttpSession {
  /** the JSON-RPC request ID used by the most recent send call */
  public lastRequestId: RequestId | undefined;

  /** session identifier assigned by the server */
  public sessionId = '';

  readonly #endpoint: string;

  #nextId = 1;

  /**
   * prepares a session, which starts with the initialize request
   * @param endpoint full URL of the MCP HTTP endpoint
   */
  constructor(endpoint: string) {
    this.#endpoint = endpoint;
  }

  /**
   * sends a JSON-RPC request to the server and parses the response
   * @param method JSON-RPC method name
   * @param params optional parameters for the method
   * @returns the result field from the JSON-RPC response
   */
  public async send(
    method: string,
    params?: Record<string, unknown>,
  ): Promise<unknown> {
    const id = this.#nextId;
    this.#nextId += 1;
    this.lastRequestId = id;

    const response = await this.#post(
      JSON.stringify(buildMessage(method, params, id)),
    );

    // capture session ID from response headers if present
    this.sessionId = response.headers.get(SESSION_HEADER) ?? this.sessionId;

    return unwrapResult(await parseResponse(response));
  }

  /**
   * sends a JSON-RPC notification to the server (no id field, fire-and-forget)
   * @param method JSON-RPC notification method name
   * @param params optional parameters for the notification
   */
  public async sendNotification(
    method: string,
    params?: Record<string, unknown>,
  ): Promise<void> {
    await this.#post(JSON.stringify(buildMessage(method, params)));
  }

  /**
   * sends an arbitrary raw string to the server without JSON parsing or envelope wrapping
   *
   * the provided string is sent as-is in the request body. this enables edge-case
   * testing such as malformed JSON, truncated payloads, and duplicate request IDs.
   * @param json raw string to send as the request body
   * @returns the raw HTTP response including status, headers, and body text
   */
  public async sendRawMessage(json: string): Promise<RawHttpResponse> {
    const response = await this.#post(json);
    const { status, headers } = response;

    return { status, headers, body: await response.text() };
  }

  /**
   * calls a tool with task metadata for async task lifecycle testing
   * @param name tool name to invoke
   * @param args tool arguments matching the tool's input schema
   * @param task task metadata
   * @param task.ttl milliseconds the server should keep the task for
   * @returns the result of the tool call including task information
   */
  public async callToolWithTask(
    name: string,
    args: Record<string, unknown>,
    task: { ttl: number },
  ): Promise<unknown> {
    return this.send('tools/call', { name, arguments: args, task });
  }

  /**
   * opens an SSE stream for receiving server-to-client requests
   * @returns readable stream of SSE data
   * @throws {Error} when the server does not return a valid response body
   */
  public async openSseStream(): Promise<ReadableStream<Uint8Array>> {
    const response = await fetch(this.#endpoint, {
      headers: { Accept: SSE_ACCEPT, ...this.#sessionHeader },
    });

    if (!response.body) {
      throw new Error('SSE response has no body');
    }

    return response.body;
  }

  /**
   * answers a server-to-client request received via the SSE stream
   * @param id request ID from the server-initiated request
   * @param result result payload to send back
   */
  public async respondToRequest(id: RequestId, result: unknown): Promise<void> {
    await this.#post(JSON.stringify({ jsonrpc: JSONRPC_VERSION, id, result }));
  }

  /** closes the session by sending a DELETE request to the server */
  public async close(): Promise<void> {
    if (!this.sessionId) {
      return;
    }

    try {
      await fetch(this.#endpoint, {
        method: 'DELETE',
        headers: this.#sessionHeader,
      });
    } catch {
      // best-effort cleanup; ignore errors during teardown
    }
  }

  /**
   * names the session, once the server has assigned one
   * @returns headers to add to a request
   */
  get #sessionHeader(): Record<string, string> {
    return this.sessionId ? { [SESSION_HEADER]: this.sessionId } : {};
  }

  /**
   * posts a body to the MCP endpoint
   * @param body text to send, usually a JSON-RPC message
   * @returns response whose body is still unread
   */
  async #post(body: string): Promise<Response> {
    return fetch(this.#endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': JSON_CONTENT_TYPE,
        'Accept': `${JSON_CONTENT_TYPE}, ${SSE_ACCEPT}`,
        'MCP-Protocol-Version': LATEST_SESSION_PROTOCOL_VERSION,
        ...this.#sessionHeader,
      },
      body,
    });
  }
}

// FUNCTIONS //

/**
 * creates a raw HTTP MCP session by performing the initialization handshake
 * @param mcpEndpoint full URL of the MCP HTTP endpoint
 * @returns initialized raw HTTP session
 */
export async function createRawHttpSession(
  mcpEndpoint: string,
): Promise<RawHttpSession> {
  const session = new RawHttpSession(mcpEndpoint);

  await session.send('initialize', {
    protocolVersion: LATEST_SESSION_PROTOCOL_VERSION,
    capabilities: {
      roots: { listChanged: true },
      sampling: { context: {}, tools: {} },
    },
    clientInfo: CLIENT_INFO,
  });
  await session.sendNotification('notifications/initialized');

  return session;
}

/**
 * reads the JSON-RPC answer from a response, whether sent as JSON or as an event
 * @param response response to a JSON-RPC request
 * @returns parsed answer
 * @throws {Error} when the event stream carries no message
 */
async function parseResponse(
  response: Response,
): Promise<JsonRpcResponseMessage> {
  const contentType = response.headers.get('content-type') ?? '';

  if (!contentType.includes(SSE_ACCEPT)) {
    return (await response.json()) as JsonRpcResponseMessage;
  }

  const text = await response.text();
  const line = text
    .split('\n')
    .find((candidate) => candidate.startsWith(SSE_DATA_PREFIX));

  if (!line) {
    throw new Error('SSE response contained no data line');
  }

  return JSON.parse(
    line.slice(SSE_DATA_PREFIX.length),
  ) as JsonRpcResponseMessage;
}
