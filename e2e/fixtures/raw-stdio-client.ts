/**
 * minimal JSON-RPC client using child_process.spawn for stdio transport
 *
 * provides low-level MCP communication over stdin/stdout without the SDK
 * connector layer, enabling tests that verify raw protocol behavior,
 * server-initiated requests, and task lifecycle over stdio.
 */

import { spawn } from 'node:child_process';

import {
  JSONRPC_VERSION,
  LATEST_SESSION_PROTOCOL_VERSION,
  MCP_ERROR_CODES,
} from '@coremcp/protocol';

import { CLIENT_INFO, getStdioServerConfig } from './index';
import { buildMessage, unwrapResult } from './raw-message';

import type { ChildProcessByStdio } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';

import type { RequestId } from '@coremcp/protocol';

import type {
  JsonRpcRequestMessage,
  JsonRpcResponseMessage,
} from './raw-message';

// TYPES //

/** handler for server-initiated requests that returns a response */
type ServerRequestHandler = (
  method: string,
  params: unknown,
) => Promise<unknown>;

/** handler for server-initiated notifications (fire-and-forget, no response) */
type ServerNotificationHandler = (method: string, params: unknown) => void;

/** pending request awaiting a response from the server */
interface PendingRequest {
  /** takes the answer of the server */
  settle: (response: JsonRpcResponseMessage) => void;
  /** gives up on the answer */
  reject: (error: Error) => void;
}

/** raw stdio response returned by sendRawMessage */
export interface RawStdioResponse {
  /** parsed JSON-RPC response, or null if the response could not be parsed */
  parsed: JsonRpcResponseMessage | null;
  /** raw response line from stdout, or null if no response was received before timeout */
  raw: string | null;
}

// CONSTANTS //

/** timeout for pending requests in milliseconds (30 seconds) */
const REQUEST_TIMEOUT_MS = 30_000;

/** grace period before sending SIGKILL in milliseconds */
const KILL_GRACE_PERIOD_MS = 5000;

// SESSION //

/** raw stdio MCP session for low-level protocol testing */
export class RawStdioSession {
  /** the JSON-RPC request ID used by the most recent send call */
  public lastRequestId: RequestId | undefined;

  readonly #process: ChildProcessByStdio<Writable, Readable, null>;

  readonly #pending = new Map<RequestId, PendingRequest>();

  #nextId = 1;

  /** start of a line whose end has not arrived yet */
  #incompleteLine = '';

  #requestHandler?: ServerRequestHandler;

  #notificationHandler?: ServerNotificationHandler;

  /** spawns the test server, whose session starts with the initialize request */
  constructor() {
    const { command, args } = getStdioServerConfig();

    this.#process = spawn(command, args, {
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    this.#process.stdout.on('data', (chunk: Buffer) => {
      this.#read(chunk.toString());
    });
  }

  /**
   * sends a JSON-RPC request and waits for the matching response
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

    const { promise, resolve, reject } =
      Promise.withResolvers<JsonRpcResponseMessage>();
    const timeout = setTimeout(() => {
      reject(new Error(`Request ${method} (id=${id}) timed out`));
    }, REQUEST_TIMEOUT_MS);

    this.#pending.set(id, { settle: resolve, reject });
    this.#write(buildMessage(method, params, id));

    try {
      return unwrapResult(await promise);
    } finally {
      clearTimeout(timeout);
      this.#pending.delete(id);
    }
  }

  /**
   * sends a JSON-RPC notification to the server (no id field, fire-and-forget)
   * @param method JSON-RPC notification method name
   * @param params optional parameters for the notification
   */
  public sendNotification(
    method: string,
    params?: Record<string, unknown>,
  ): void {
    this.#write(buildMessage(method, params));
  }

  /**
   * sends an arbitrary raw string to the server without JSON parsing or envelope wrapping
   *
   * the provided string is written directly to stdin followed by a newline.
   * this enables edge-case testing such as malformed JSON and truncated payloads.
   * waits for a response line on stdout or times out after the standard timeout.
   * @param json raw string to write to stdin
   * @returns the raw stdio response with parsed and raw fields
   */
  public async sendRawMessage(json: string): Promise<RawStdioResponse> {
    const { stdin, stdout } = this.#process;
    const { promise, resolve } = Promise.withResolvers<string | null>();
    const timeout = setTimeout(resolve, REQUEST_TIMEOUT_MS, null);

    const onData = (chunk: Buffer): void => {
      const lines = chunk.toString().split('\n');
      const line = lines.find((candidate) => candidate.trim());

      if (line) {
        resolve(line.trim());
      }
    };

    stdout.on('data', onData);
    stdin.write(`${json}\n`);

    const raw = await promise;

    clearTimeout(timeout);
    stdout.off('data', onData);

    return {
      parsed:
        raw === null ? null : (parseLine(raw) as JsonRpcResponseMessage | null),
      raw,
    };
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
   * registers a handler for server-initiated requests
   * @param handler function whose return value is sent back as the response
   */
  public onServerRequest(handler: ServerRequestHandler): void {
    this.#requestHandler = handler;
  }

  /**
   * registers a handler for server-initiated notifications
   * @param handler function called for each notification, to which no response is sent
   */
  public onServerNotification(handler: ServerNotificationHandler): void {
    this.#notificationHandler = handler;
  }

  /**
   * closes the session by terminating the child process
   *
   * rejects all pending requests first, and stops waiting for the process
   * after the grace period.
   */
  public async close(): Promise<void> {
    if (this.#process.killed) {
      return;
    }

    for (const { reject } of this.#pending.values()) {
      reject(new Error('Session closed'));
    }

    await new Promise<void>((resolve) => {
      const timeout = setTimeout(() => {
        this.#process.kill('SIGKILL');
        resolve();
      }, KILL_GRACE_PERIOD_MS);

      this.#process.once('exit', () => {
        clearTimeout(timeout);
        resolve();
      });
      this.#process.kill('SIGTERM');
    });
  }

  /**
   * reads messages from a piece of output, one per line
   * @param text output that may end in the middle of a line
   */
  #read(text: string): void {
    const lines = `${this.#incompleteLine}${text}`.split('\n');

    this.#incompleteLine = lines.pop() ?? '';

    for (const line of lines) {
      const message = parseLine(line);

      if (message) {
        this.#handle(message);
      }
    }
  }

  /**
   * passes a message on to whoever waits for it
   * @param message message received from the server
   */
  #handle(message: JsonRpcRequestMessage | JsonRpcResponseMessage): void {
    if (!('method' in message)) {
      this.#pending.get(message.id)?.settle(message);
    } else if (message.id === undefined) {
      this.#notificationHandler?.(message.method, message.params);
    } else {
      void this.#answer(message);
    }
  }

  /**
   * answers a server-initiated request with what its handler returns
   * @param request request received from the server
   */
  async #answer(request: JsonRpcRequestMessage): Promise<void> {
    const { id, method, params } = request;

    if (!this.#requestHandler) {
      return;
    }

    try {
      const result = await this.#requestHandler(method, params);

      this.#write({ jsonrpc: JSONRPC_VERSION, id, result });
    } catch (error) {
      this.#write({
        jsonrpc: JSONRPC_VERSION,
        id,
        error: {
          code: MCP_ERROR_CODES.INTERNAL_ERROR,
          message: error instanceof Error ? error.message : 'Internal error',
        },
      });
    }
  }

  /**
   * writes a message to the server, unless it can no longer read
   * @param message JSON-RPC message to send
   */
  #write(message: object): void {
    if (this.#process.stdin.writable) {
      this.#process.stdin.write(`${JSON.stringify(message)}\n`);
    }
  }
}

// FUNCTIONS //

/**
 * creates a raw stdio MCP session by spawning the test server and initializing
 * @returns initialized raw stdio session
 */
export async function createRawStdioSession(): Promise<RawStdioSession> {
  const session = new RawStdioSession();

  await session.send('initialize', {
    protocolVersion: LATEST_SESSION_PROTOCOL_VERSION,
    capabilities: {
      roots: { listChanged: true },
      sampling: { context: {}, tools: {} },
    },
    clientInfo: CLIENT_INFO,
  });
  session.sendNotification('notifications/initialized');

  return session;
}

/**
 * parses one line of output
 * @param line line written by the server
 * @returns message, or null for anything else such as diagnostic output
 */
function parseLine(
  line: string,
): JsonRpcRequestMessage | JsonRpcResponseMessage | null {
  try {
    return JSON.parse(line) as JsonRpcRequestMessage | JsonRpcResponseMessage;
  } catch {
    return null;
  }
}
