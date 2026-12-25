import { Agent, request } from 'node:http';
import { promisify } from 'node:util';

import { McpServer } from '@coremcp/server';
import Fastify from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { registerMcpRoutes } from '#routes/mcp';

import type { IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { CallTool } from '@coremcp/server';
import type { FastifyInstance } from 'fastify';
import type { Mock } from 'vitest';

import type { ResolveUserId } from '#types';

const PROTOCOL_VERSION = '2025-11-25';

const callTool = vi.fn<CallTool>(async () => ({ content: [] }));
const resolveUserId = vi.fn<ResolveUserId>(async () => undefined);

// a client keeps its connections open for the next request
const agent = new Agent({ keepAlive: true });

/**
 * starts a server on a free port and opens a session
 * @returns the running server and the way to send requests within the session
 */
async function start(): Promise<{
  app: FastifyInstance;
  server: McpServer;
  closeServer: Mock<McpServer['close']>;
  send: (method: string, message?: object) => Promise<IncomingMessage>;
}> {
  const app = Fastify();
  const server = new McpServer({
    serverInfo: { name: 'test-server', version: '1.0.0' },
    tools: [
      {
        name: 'wait',
        description: 'Waits',
        inputSchema: { type: 'object', required: [] },
      },
    ],
    handlers: { callTool },
  });
  // called after the http server has ended its streams
  const closeServer = vi.spyOn(server, 'close');
  app.register(registerMcpRoutes(server, resolveUserId));
  await app.listen({ port: 0, host: '127.0.0.1' });
  const { port } = app.server.address() as AddressInfo;

  const { headers } = await app.inject({
    method: 'POST',
    url: '/mcp',
    headers: {
      'accept': 'application/json',
      'content-type': 'application/json',
    },
    payload: {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'test-client', version: '1.0.0' },
      },
    },
  });

  const send = async (
    method: string,
    message?: object,
  ): Promise<IncomingMessage> =>
    new Promise((resolve, reject) => {
      request({
        agent,
        host: '127.0.0.1',
        port,
        path: '/mcp',
        method,
        headers: {
          'accept': 'text/event-stream',
          'content-type': 'application/json',
          'mcp-protocol-version': PROTOCOL_VERSION,
          'mcp-session-id': headers['mcp-session-id'] as string,
        },
      })
        .once('response', resolve)
        .once('error', reject)
        .end(message && JSON.stringify(message));
    });

  return { app, server, closeServer, send };
}

/**
 * reads a response to its end
 * @param response response to read
 * @returns everything the server sent
 */
async function readAll(response: IncomingMessage): Promise<string> {
  let text = '';
  for await (const chunk of response) {
    text += String(chunk);
  }

  return text;
}

describe('fn:registerMcpRoutes / shutdown', () => {
  afterEach(() => {
    agent.destroy();
    vi.clearAllMocks();
  });

  it('should end the stream of a session', async () => {
    const { app, send } = await start();
    const stream = await send('GET');
    const content = readAll(stream);

    await app.close();

    expect(stream.statusCode).toBe(200);
    await expect(content).resolves.toBe('');
  });

  it('should open no stream for a client identified too late', async () => {
    const { app, closeServer, send } = await start();
    const { promise, resolve } = Promise.withResolvers<undefined>();
    resolveUserId.mockReturnValueOnce(promise);
    const pending = send('GET');
    await vi.waitFor(() => expect(resolveUserId).toHaveBeenCalledTimes(2));

    const closed = app.close();
    await vi.waitFor(() => expect(closeServer).toHaveBeenCalledOnce());
    resolve(undefined);
    const response = await pending;
    response.resume();
    await closed;

    expect(response.statusCode).toBe(503);
  });

  it('should answer a running request before it stops', async () => {
    const { app, closeServer, send } = await start();
    const { promise, resolve } = Promise.withResolvers<{ content: [] }>();
    callTool.mockReturnValueOnce(promise);
    const pending = send('POST', {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'wait', arguments: {} },
    });
    await vi.waitFor(() => expect(callTool).toHaveBeenCalledOnce());

    const closed = app.close();
    await vi.waitFor(() => expect(closeServer).toHaveBeenCalledOnce());
    resolve({ content: [] });
    const content = await readAll(await pending);
    await closed;

    expect(content).toContain('"id":2');
  });

  it('should close the connection of a request that fails', async () => {
    const { app, server, closeServer, send } = await start();
    const { promise, reject } = Promise.withResolvers<void>();
    const handleMessage = vi
      .spyOn(server, 'handleMessage')
      .mockReturnValueOnce(promise);
    const pending = send('POST', { jsonrpc: '2.0', id: 2, method: 'ping' });
    await vi.waitFor(() => expect(handleMessage).toHaveBeenCalledOnce());

    const closed = app.close();
    await vi.waitFor(() => expect(closeServer).toHaveBeenCalledOnce());
    reject(new Error('storage failed'));
    const response = await pending;
    const content = await readAll(response);
    await closed;

    expect(response.statusCode).toBe(500);
    expect(content).toContain('Internal error');
  });

  it('should end a stream that fails after it started', async () => {
    const { app, server, send } = await start();
    vi.spyOn(server, 'handleMessage').mockImplementationOnce(
      async (_, { write }) => {
        await write({ jsonrpc: '2.0', id: 2, result: {} });
        throw new Error('storage failed');
      },
    );

    const response = await send('POST', {
      jsonrpc: '2.0',
      id: 2,
      method: 'ping',
    });
    const content = await readAll(response);
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(content).toContain('"id":2');
  });

  it('should open no stream for a session it does not know', async () => {
    const { app } = await start();

    const { statusCode } = await app.inject({
      method: 'GET',
      url: '/mcp',
      headers: { 'accept': 'text/event-stream', 'mcp-session-id': 'unknown' },
    });
    await app.close();

    expect(statusCode).toBe(404);
  });

  it('should open no stream for a client that left', async () => {
    const { app, server, send } = await start();
    const resumeMessage = vi.spyOn(server, 'resumeMessage');
    const { promise, resolve } = Promise.withResolvers<undefined>();
    resolveUserId.mockReturnValueOnce(promise);
    const pending = expect(send('GET')).rejects.toThrow('socket hang up');
    await vi.waitFor(() => expect(resolveUserId).toHaveBeenCalledTimes(2));

    agent.destroy();
    await pending;
    await vi.waitFor(async () => {
      const count = await promisify(app.server.getConnections).call(app.server);
      expect(count).toBe(0);
    });
    resolve(undefined);
    await app.close();

    expect(resumeMessage).not.toHaveBeenCalled();
  });
});
