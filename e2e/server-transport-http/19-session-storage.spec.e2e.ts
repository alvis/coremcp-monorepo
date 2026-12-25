/**
 * session storage tests for the coremcp HTTP server transport
 *
 * validates that a client hears every notification exactly once, whatever
 * stores its session, and also after the server has been restarted.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemorySessionStore } from '@coremcp/core/session/store/memory';
import { McpServer } from '@coremcp/server';
import { HTTPTransport } from '@coremcp/server-fastify';
import { LocalSessionStore } from '@coremcp/session-local';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createRawHttpSession, getAvailablePort } from '../fixtures/index';

import type { SessionStore } from '@coremcp/core';

// TYPES //

/** a server and how to stop it */
interface RunningServer {
  /** address of the MCP endpoint */
  endpoint: string;
  /** stops the server */
  stop: () => Promise<void>;
}

/** what a client has heard on its stream */
interface Listener {
  /** labels of the notifications in the order they arrived */
  labels: string[];
  /** leaves the stream */
  stop: () => Promise<void>;
}

// CONSTANTS //

/** time for an unwanted copy of a notification to arrive */
const SETTLE_TIME = 1500;

/** work to undo after each test, in the order it has to happen */
const cleanups: Array<() => Promise<void>> = [];

// HELPERS //

/**
 * starts a server with a tool that sends a notification to the client
 * @param port port to listen on
 * @param sessionStore where the server keeps its sessions
 * @returns the running server
 */
async function startServer(
  port: number,
  sessionStore?: SessionStore,
): Promise<RunningServer> {
  const mcpServer = new McpServer({
    serverInfo: { name: 'storage-server', version: '1.0.0' },
    sessionStore,
    tools: [
      {
        name: 'announce',
        description: '',
        inputSchema: { type: 'object', required: [] },
      },
    ],
    handlers: {
      callTool: async (
        { arguments: { label } = {} },
        { session, channelId },
      ) => {
        const method = 'notifications/message';
        // to everybody first, then to whoever is connected during this call
        await session.notify({
          method,
          params: { level: 'info', data: label },
        });
        await session.notify(
          {
            method,
            params: { level: 'info', data: `${label as string}-scoped` },
          },
          { channelId },
        );

        return { content: [] };
      },
    },
  });
  const transport = new HTTPTransport({ mcpServer, port });
  await transport.start();
  const stop = async (): Promise<void> => transport.stop();
  cleanups.push(stop);

  return { endpoint: `http://127.0.0.1:${port}/mcp`, stop };
}

/**
 * deletes the files of a store, whose server may still record who has left
 * @param directory directory to delete
 */
async function removeDirectory(directory: string): Promise<void> {
  await rm(directory, { recursive: true, maxRetries: 5, retryDelay: 100 });
}

/**
 * collects the notifications that arrive on a stream
 * @param stream open stream of the client
 * @returns what has arrived so far
 */
function listen(stream: ReadableStream<Uint8Array>): Listener {
  const labels: string[] = [];
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader();

  const collect = async (): Promise<void> => {
    let text = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        return;
      }

      text += value;
      labels.splice(
        0,
        labels.length,
        ...Array.from(
          text.matchAll(/"data":"([^"]+)"/g),
          ([, label = '']) => label,
        ),
      );
    }
  };
  // the stream breaks when the server stops
  void collect().catch(() => undefined);

  return { labels, stop: async () => reader.cancel().catch(() => undefined) };
}

// TEST SUITES //

describe('session storage', () => {
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).toReversed()) {
      await cleanup();
    }
  });

  it.each(['none', 'memory', 'local'] as const)(
    'should deliver each notification once with storage: %s',
    async (kind) => {
      const directory = await mkdtemp(join(tmpdir(), 'coremcp-storage-'));
      cleanups.push(async () => removeDirectory(directory));
      const memoryStore = new MemorySessionStore();
      // a restarted server has nothing but what is in the store
      const createStore = {
        none: () => undefined,
        memory: () => memoryStore,
        local: () => new LocalSessionStore({ storeDirectory: directory }),
      }[kind];
      const port = await getAvailablePort();
      const server = await startServer(port, createStore());
      const client = await createRawHttpSession(server.endpoint);
      const listener = listen(await client.openSseStream());

      for (const label of ['1', '2', '3']) {
        await client.send('tools/call', {
          name: 'announce',
          arguments: { label },
        });
      }
      await new Promise((resolve) => setTimeout(resolve, SETTLE_TIME));

      expect(listener.labels).toEqual(
        ['1', '2', '3'].flatMap((label) => [label, `${label}-scoped`]),
      );

      await listener.stop();
    },
  );

  it.each(['memory', 'local'] as const)(
    'should deliver each notification once after a restart with storage: %s',
    async (kind) => {
      const directory = await mkdtemp(join(tmpdir(), 'coremcp-storage-'));
      cleanups.push(async () => removeDirectory(directory));
      const memoryStore = new MemorySessionStore();
      const createStore = {
        memory: () => memoryStore,
        local: () => new LocalSessionStore({ storeDirectory: directory }),
      }[kind];
      const port = await getAvailablePort();
      const server = await startServer(port, createStore());
      const client = await createRawHttpSession(server.endpoint);
      await client.send('tools/call', {
        name: 'announce',
        arguments: { label: 'before' },
      });
      await server.stop();
      const { endpoint } = await startServer(port, createStore());
      // connections to the stopped server are only noticed when used
      await vi.waitFor(async () => fetch(endpoint));

      // both reach the new server at once, before it knows the session
      const [stream] = await Promise.all([
        client.openSseStream(),
        client.send('ping'),
      ]);
      const listener = listen(stream);
      await client.send('tools/call', {
        name: 'announce',
        arguments: { label: 'after' },
      });
      await vi.waitFor(() => expect(listener.labels).toContain('after-scoped'));
      await new Promise((resolve) => setTimeout(resolve, SETTLE_TIME));

      expect(listener.labels).toEqual(['after', 'after-scoped']);

      await listener.stop();
    },
  );
});
