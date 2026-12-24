import { META_KEYS } from '@coremcp/protocol';
import { McpServer } from '@coremcp/server';
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HTTPTransport } from '#http';
import { registerMcpRoutes } from '#routes/mcp';

import type { CallTool } from '@coremcp/server';

import type { ResolveUserId } from '#types';

describe('stateless requests over a real connection', () => {
  let server: McpServer;
  let transport: HTTPTransport;
  let endpoint: string;

  const callTool = vi.fn<CallTool>(async (_, { abort }) => {
    await new Promise((resolve) => {
      abort.addEventListener('abort', resolve);
    });

    return { content: [] };
  });

  const post = async (
    method: string,
    params: Record<string, unknown>,
    { signal, url = endpoint }: { signal?: AbortSignal; url?: string } = {},
  ): Promise<Response> =>
    fetch(url, {
      method: 'POST',
      signal,
      headers: {
        'accept': 'application/json, text/event-stream',
        'content-type': 'application/json',
        'mcp-protocol-version': '2026-07-28',
        'mcp-method': method,
        ...(typeof params.name === 'string' && { 'mcp-name': params.name }),
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method,
        params: {
          ...params,
          _meta: {
            [META_KEYS.PROTOCOL_VERSION]: '2026-07-28',
            [META_KEYS.CLIENT_CAPABILITIES]: {},
          },
        },
      }),
    });

  beforeEach(async () => {
    const port = Math.floor(Math.random() * 50_000) + 10_000;
    server = new McpServer({
      serverInfo: { name: 'test-server', version: '1.0.0' },
      tools: [],
      handlers: { callTool },
    });
    transport = new HTTPTransport({
      mcpServer: server,
      host: '127.0.0.1',
      port,
    });
    endpoint = `http://127.0.0.1:${port}/mcp`;
    await transport.start();
  });

  afterEach(async () => {
    await transport.stop();
  });

  it('should cancel a request whose client closes the connection', async () => {
    const controller = new AbortController();
    const response = post(
      'tools/call',
      { name: 'wait' },
      { signal: controller.signal },
    );
    await vi.waitFor(() => expect(callTool).toHaveBeenCalled());

    controller.abort();

    await expect(response).rejects.toThrow('aborted');
    await vi.waitFor(() => expect(server.status.pendingRequests).toBe(0));
  });

  it('should not hold on to a client that leaves while it is identified', async () => {
    const lookup = Promise.withResolvers<string>();
    const resolveUserId = vi.fn<ResolveUserId>(async () => lookup.promise);
    const app = Fastify();
    const closed = vi.fn();
    app.addHook('onRequest', async (_, reply) => {
      reply.raw.once('close', closed);
    });
    app.register(registerMcpRoutes(server, resolveUserId));
    const url = `${await app.listen({ host: '127.0.0.1', port: 0 })}/mcp`;
    const controller = new AbortController();
    const response = post(
      'subscriptions/listen',
      { notifications: { toolsListChanged: true } },
      { signal: controller.signal, url },
    );
    await vi.waitFor(() => expect(resolveUserId).toHaveBeenCalled());

    controller.abort();
    await expect(response).rejects.toThrow('aborted');
    await vi.waitFor(() => expect(closed).toHaveBeenCalled());
    lookup.resolve('alice');

    await expect(server.close()).resolves.toBeUndefined();
    await expect(app.close()).resolves.toBeUndefined();
    expect(server.status.pendingRequests).toBe(0);
  });

  it('should open no stream for a client identified while it stops', async () => {
    const lookup = Promise.withResolvers<string>();
    const resolveUserId = vi.fn<ResolveUserId>(async () => lookup.promise);
    const app = Fastify();
    app.register(registerMcpRoutes(server, resolveUserId));
    const url = `${await app.listen({ host: '127.0.0.1', port: 0 })}/mcp`;
    const response = post(
      'subscriptions/listen',
      { notifications: { toolsListChanged: true } },
      { url },
    );
    await vi.waitFor(() => expect(resolveUserId).toHaveBeenCalled());

    const stopped = app.close();
    await new Promise(setImmediate);
    lookup.resolve('alice');

    const { status } = await response;
    await expect(stopped).resolves.toBeUndefined();
    expect(status).toBe(503);
  });

  it('should close the connection of a stream that ends while it stops', async () => {
    const result = Promise.withResolvers<{ content: [] }>();
    callTool.mockImplementationOnce(async (_, { session }) => {
      await session.notify({
        method: 'notifications/progress',
        params: { progressToken: 1, progress: 1 },
      });

      return result.promise;
    });
    const app = Fastify();
    app.register(registerMcpRoutes(server, async () => undefined));
    const url = `${await app.listen({ host: '127.0.0.1', port: 0 })}/mcp`;
    const response = await post('tools/call', { name: 'wait' }, { url });

    const stopped = app.close();
    await new Promise(setImmediate);
    result.resolve({ content: [] });

    await expect(response.text()).resolves.toContain('"result"');
    await expect(stopped).resolves.toBeUndefined();
  }, 5000);

  it('should end open streams with a response when the server stops', async () => {
    const response = await post('subscriptions/listen', {
      notifications: { toolsListChanged: true },
    });
    await server.notifyListChanged('tools');

    const [body] = await Promise.all([response.text(), transport.stop()]);

    const events = body
      .split('\n\n')
      .filter((event) => event.startsWith('data: '))
      .map((event) => JSON.parse(event.slice('data: '.length)) as unknown);
    expect(events).toEqual([
      expect.objectContaining({
        method: 'notifications/subscriptions/acknowledged',
      }),
      expect.objectContaining({ method: 'notifications/tools/list_changed' }),
      expect.objectContaining({
        id: 1,
        result: expect.objectContaining({
          _meta: expect.objectContaining({ [META_KEYS.SUBSCRIPTION_ID]: 1 }),
        }),
      }),
    ]);
  });
});
