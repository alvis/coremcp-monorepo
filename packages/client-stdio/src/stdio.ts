import { spawn } from 'node:child_process';

import {
  McpConnector,
  connect,
  disconnect,
  onClose,
  onMessage,
  send,
  status,
} from '@coremcp/client/connector';

import { jsonifyError } from '@coremcp/core';

import { GRACEFUL_TIMEOUT_MS, SIGTERM_TIMEOUT_MS } from '#constants';

import type { ChildProcess } from 'node:child_process';

import type { JsonRpcMessage } from '@coremcp/protocol';

import type { StdioConnectorParams } from '#types';

/**
 * stdio transport implementation for MCP communication
 * This connector spawns a child process and communicates with it via stdin/stdout
 * using line-delimited JSON (JSON-RPC 2.0). It handles process lifecycle management
 * including graceful shutdown with a fallback escalation sequence: stdin close →
 * SIGTERM → SIGKILL.
 * @example
 * ```typescript
 * const connector = new StdioConnector({
 *   name: 'my-server',
 *   command: 'node',
 *   args: ['server.js'],
 *   clientInfo: { name: 'my-client', version: '1.0.0' },
 *   capabilities: { roots: { listChanged: true } }
 * });
 *
 * await connector.connect();
 * const tools = await connector.listTools();
 * await connector.disconnect();
 * ```
 */
export class StdioConnector extends McpConnector {
  #command: string;
  #args: string[];
  #env?: Record<string, string>;

  /** spawned child server process for server communication */
  #serverProcess?: ChildProcess;

  /**
   * creates a new stdio transport connector
   * @param params Configuration object containing command and arguments
   * @param params.command Command to spawn (e.g., 'node', '/usr/bin/python')
   * @param params.args Optional command-line arguments for the spawned process
   * @param params.env Optional environment variables to pass to the spawned process
   * @param params.name Connector name for identification
   * @param params.clientInfo Client information for the MCP protocol
   * @param params.capabilities Client capabilities for the MCP protocol
   * @param params.log Optional logging function
   * The command will be spawned when {@link connect} is called, not during construction.
   */
  constructor(params: StdioConnectorParams) {
    super(params);

    this.#command = params.command;
    this.#args = params.args ?? [];
    this.#env = params.env;
  }

  /**
   * sends a message through stdin to the spawned process
   * @internal
   * @param message JSON-RPC 2.0 message to send to the server
   * @returns Promise that resolves when the message is written to stdin
   * @throws {Error} when writing to stdin fails
   * Messages are serialized as line-delimited JSON (JSONL format).
   * This method is only called after the connection is established.
   */
  public async [send](message: JsonRpcMessage): Promise<void> {
    // NOTE: the only places that call [send] are connect (after spawning the process) and the public send method in the base class (which checks status === 'connected' first)

    const jsonl = JSON.stringify(message) + '\n';

    const serverProcess = this.#serverProcess;

    if (!serverProcess?.stdin) {
      throw new Error('MCP server process is not running');
    }

    const { stdin } = serverProcess;

    return new Promise<void>((resolve, reject) => {
      stdin.write(jsonl, (error) => {
        if (error) {
          this.info.log?.(
            'error',
            'Failed to write message to child process stdin',
            jsonifyError(error),
          );
          this.#lose(serverProcess, error);
          reject(error);
        } else {
          this.info.log?.('debug', 'Message sent to child process stdin');
          resolve();
        }
      });
    });
  }

  /**
   * establishes connection by spawning child process
   * @internal
   * @returns Promise that resolves when the process has been spawned
   * This method:
   * 1. Spawns the configured command as a child process with piped stdin/stdout
   * 2. Sets up message handling for line-delimited JSON from stdout
   * 3. Sets up error and close event handlers
   *
   * The base class agrees on a protocol version with the server afterwards.
   *
   * The spawned process will inherit stderr for debugging output.
   */
  public async [connect](): Promise<void> {
    const serverProcess: ChildProcess = spawn(this.#command, this.#args, {
      stdio: ['pipe', 'pipe', 'inherit'],
      env: this.#env ?? process.env,
    });
    this.#serverProcess = serverProcess;

    // comes first, since a process that could not be started has nothing else
    serverProcess.on('error', (error) => {
      this.info.log?.(
        'error',
        'Failed to communicate with the child process',
        jsonifyError(error),
      );

      if (serverProcess.pid === undefined) {
        this.#lose(serverProcess, error);
      }
    });

    /** buffer for accumulating partial json messages */
    let buffer = '';

    serverProcess.stdout?.setEncoding('utf8');
    serverProcess.stdout?.on('data', async (chunk: string) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? ''; // keep incomplete line in buffer

      for (const line of lines) {
        const message = this.#parseLine(line.trim());
        if (message) {
          await this[onMessage](message);
        }
      }
    });

    // each write reports its own failure, without a listener it would be thrown
    serverProcess.stdin?.on('error', () => undefined);

    serverProcess.on('close', (code) => {
      if (this.#serverProcess !== serverProcess) {
        return; // given up before
      }

      this.#serverProcess = undefined;
      this[onClose](
        new Error(`MCP server process exited with code ${code ?? 'unknown'}`),
      );
      this.info.log?.('info', 'MCP server process terminated', {
        exitCode: code,
      });
    });
  }

  /**
   * gives up on a process that can't be talked to any more
   * @param serverProcess process that failed
   * @param error how it failed
   */
  #lose(serverProcess: ChildProcess, error: Error): void {
    if (this.#serverProcess !== serverProcess) {
      return; // given up before
    }

    this.#serverProcess = undefined;
    this[onClose](error);
    void this.#terminate(serverProcess).catch(() => undefined); // logged there
  }

  /**
   * parses a line of JSON text into a JSON-RPC message
   * @param line Raw JSON string to parse (without newline)
   * @returns Parsed JSON-RPC message, or undefined if parsing fails
   * Malformed JSON is logged as a warning but does not throw an error.
   * This allows the connection to continue even if individual messages are corrupted.
   */
  #parseLine(line: string): JsonRpcMessage | void {
    try {
      return JSON.parse(line) as JsonRpcMessage;
    } catch (error) {
      this.info.log?.(
        'warn',
        'Received malformed JSON message from child process',
        {
          line,
          error: jsonifyError(error),
        },
      );
    }
  }

  /**
   * creates a promise that resolves when the process exits or times out
   * @param serverProcess the child process to wait for
   * @param timeoutMs maximum time to wait in milliseconds
   * @returns promise resolving to true if process exited, false if timed out
   */
  async #waitForProcessExit(
    serverProcess: ChildProcess,
    timeoutMs: number,
  ): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      if (
        serverProcess.exitCode !== null ||
        serverProcess.signalCode ||
        serverProcess.pid === undefined
      ) {
        resolve(true);

        return;
      }

      const onClose = (): void => {
        clearTimeout(timer);
        resolve(true);
      };

      const timer = setTimeout(() => {
        serverProcess.removeListener('close', onClose);
        resolve(false);
      }, timeoutMs);

      serverProcess.once('close', onClose);
    });
  }

  /**
   * attempts to close the stdin stream of the child process
   * @param serverProcess the child process whose stdin to close
   */
  #closeStdin(serverProcess: ChildProcess): void {
    try {
      serverProcess.stdin?.end();
      this.info.log?.(
        'debug',
        'Closed stdin stream to initiate graceful shutdown',
      );
    } catch (error) {
      this.info.log?.(
        'warn',
        'Failed to close stdin stream',
        jsonifyError(error),
      );
    }
  }

  /**
   * sends a signal to the child process
   * @param serverProcess the child process to signal
   * @param signal the signal to send (SIGTERM or SIGKILL)
   * @throws {Error} when sending SIGKILL fails
   */
  #sendSignal(
    serverProcess: ChildProcess,
    signal: 'SIGTERM' | 'SIGKILL',
  ): void {
    try {
      serverProcess.kill(signal);
      const level = signal === 'SIGKILL' ? 'warn' : 'debug';
      const message =
        signal === 'SIGKILL'
          ? 'Force killed process with SIGKILL'
          : `Sent ${signal} to process`;
      this.info.log?.(level, message);
    } catch (error) {
      const level = signal === 'SIGKILL' ? 'error' : 'warn';
      const message =
        signal === 'SIGKILL'
          ? 'Failed to force kill child process'
          : `Failed to send ${signal}`;
      this.info.log?.(level, message, jsonifyError(error));

      if (signal === 'SIGKILL') {
        throw error;
      }
    }
  }

  /**
   * terminates the spawned process and cleans up resources
   * @internal
   * @returns Promise that resolves when the process is terminated
   * @throws {Error} when force killing the process fails (only in final SIGKILL stage)
   * Implements a graceful shutdown sequence with escalating termination signals:
   *
   * 1. **Stage 1: Stdin close (3 second timeout)**
   *    - Closes the stdin stream to signal the server to exit gracefully
   *    - Many well-behaved servers will exit when stdin is closed
   *
   * 2. **Stage 2: SIGTERM (5 second timeout)**
   *    - Sends SIGTERM signal for normal termination
   *    - Allows the server to perform cleanup operations
   *
   * 3. **Stage 3: SIGKILL (immediate)**
   *    - Force kills the process if it hasn't responded to previous signals
   *    - This stage will throw if it fails
   *
   * Errors during stdin close or SIGTERM are logged but don't prevent
   * escalation to the next stage.
   */
  public async [disconnect](): Promise<void> {
    const serverProcess = this.#serverProcess;

    if (!serverProcess) {
      return; // already disconnected
    }

    // clear reference to prevent double disconnect attempts
    this.#serverProcess = undefined;
    this[status] = 'disconnecting';

    try {
      await this.#terminate(serverProcess);
    } finally {
      this[status] = 'disconnected';
    }
  }

  /**
   * ends a process, asking nicely first
   * @param serverProcess process to end
   * @throws {Error} when even force killing it fails
   */
  async #terminate(serverProcess: ChildProcess): Promise<void> {
    // buffered output must not reach the client any more
    serverProcess.stdout?.removeAllListeners('data');

    // stage 1: close stdin to signal graceful shutdown
    const gracefulExitPromise = this.#waitForProcessExit(
      serverProcess,
      GRACEFUL_TIMEOUT_MS,
    );
    this.#closeStdin(serverProcess);

    if (await gracefulExitPromise) {
      this.info.log?.('debug', 'Process exited gracefully after stdin close');

      return;
    }

    // stage 2: send SIGTERM
    const sigtermExitPromise = this.#waitForProcessExit(
      serverProcess,
      SIGTERM_TIMEOUT_MS,
    );
    this.#sendSignal(serverProcess, 'SIGTERM');

    if (await sigtermExitPromise) {
      this.info.log?.('debug', 'Process exited after SIGTERM');

      return;
    }

    // stage 3: force kill with SIGKILL
    this.#sendSignal(serverProcess, 'SIGKILL');

    // destroy remaining stdio streams to release pipe handles so the
    // parent's event loop is not kept alive by orphaned pipes
    serverProcess.stdout?.destroy();
    serverProcess.stderr?.destroy();
  }
}
