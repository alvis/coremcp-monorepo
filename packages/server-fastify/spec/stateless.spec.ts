import { META_KEYS } from '@coremcp/protocol';
import { McpServer } from '@coremcp/server';
import Fastify from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { setupCORS } from '#cors';
import { registerMcpRoutes } from '#routes/mcp';

import type { JsonSchema } from '@coremcp/protocol';
import type { CallTool, ListTools, McpServerOptions } from '@coremcp/server';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';

const CLIENT_CAPABILITIES = META_KEYS.CLIENT_CAPABILITIES;
const PROTOCOL_VERSION = META_KEYS.PROTOCOL_VERSION;

const queryTool = {
  name: 'query',
  description: 'Runs a query',
  inputSchema: {
    type: 'object',
    properties: {
      region: { 'type': 'string', 'x-mcp-header': 'Region' },
      limit: { 'type': 'integer', 'x-mcp-header': 'Limit' },
      sql: { type: 'string' },
    },
  } as unknown as JsonSchema,
};

const callTool = vi.fn<CallTool>(async (_, { session }) => {
  await session.notify({
    method: 'notifications/progress',
    params: { progressToken: 1, progress: 1 },
  });

  return { content: [] };
});

const running = new Set<FastifyInstance>();

const start = (
  options: Partial<McpServerOptions> = {},
): { app: FastifyInstance; server: McpServer } => {
  const server = new McpServer({
    serverInfo: { name: 'test-server', version: '1.0.0' },
    tools: [queryTool],
    ...options,
  });
  const app = Fastify();
  setupCORS(app);
  app.register(registerMcpRoutes(server, async () => undefined));
  running.add(app);

  return { app, server };
};

/** request to post, with the headers a conforming client would send */
interface PostOptions {
  method: string;
  params?: Record<string, unknown>;
  meta?: Record<string, unknown>;
  headers?: Record<string, string | undefined>;
}

const post = async (
  app: FastifyInstance,
  options: PostOptions,
): Promise<LightMyRequestResponse> => {
  const { method, params, meta, headers } = options;
  const name = params?.name ?? params?.uri;
  const merged: Record<string, string | undefined> = {
    'accept': 'application/json, text/event-stream',
    'content-type': 'application/json',
    'mcp-protocol-version': '2026-07-28',
    'mcp-method': method,
    ...(typeof name === 'string' && { 'mcp-name': name }),
    ...headers,
  };

  return app.inject({
    method: 'POST',
    url: '/mcp',
    headers: Object.fromEntries(
      Object.entries(merged).filter(([, value]) => value !== undefined),
    ),
    payload: {
      jsonrpc: '2.0',
      id: 1,
      method,
      params: {
        ...params,
        _meta: {
          [PROTOCOL_VERSION]: '2026-07-28',
          [CLIENT_CAPABILITIES]: {},
          ...meta,
        },
      },
    },
  });
};

describe('stateless requests over http', () => {
  afterEach(async () => {
    await Promise.all([...running].map(async (app) => app.close()));
    running.clear();
  });

  describe('responses', () => {
    it('should answer with json when nothing comes before the response', async () => {
      const { app } = start();

      const response = await post(app, { method: 'tools/list' });

      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('application/json');
      expect(response.headers).not.toHaveProperty('mcp-session-id');
      expect(response.json()).toMatchObject({
        id: 1,
        result: { resultType: 'complete', tools: [{ name: 'query' }] },
      });
    });

    it('should open a stream for a notification ahead of the response', async () => {
      const { app } = start({ handlers: { callTool } });

      const response = await post(app, {
        method: 'tools/call',
        params: { name: 'query', arguments: {} },
      });

      const events = response.body
        .split('\n\n')
        .filter(Boolean)
        .map((event) => JSON.parse(event.replace('data: ', '')) as unknown);
      expect(response.headers).toMatchObject({
        'content-type': 'text/event-stream',
        'x-accel-buffering': 'no',
        'access-control-allow-origin': '*',
      });
      expect(events).toEqual([
        expect.objectContaining({ method: 'notifications/progress' }),
        expect.objectContaining({ id: 1 }),
      ]);
    });

    it('should leave notifications out for a client that only reads json', async () => {
      const { app } = start({ handlers: { callTool } });

      const response = await post(app, {
        method: 'tools/call',
        params: { name: 'query', arguments: {} },
        headers: { accept: 'application/json' },
      });

      expect(response.json()).toMatchObject({ id: 1, result: {} });
    });

    it('should ignore the headers of a session', async () => {
      const { app } = start();

      const response = await post(app, {
        method: 'tools/list',
        headers: { 'mcp-session-id': 'gone', 'last-event-id': '1' },
      });

      expect(response.statusCode).toBe(200);
    });

    it('should accept a notification without a body', async () => {
      const { app } = start();

      const response = await app.inject({
        method: 'POST',
        url: '/mcp',
        headers: { 'mcp-protocol-version': '2026-07-28' },
        payload: { jsonrpc: '2.0', method: 'notifications/anything' },
      });

      expect(response.statusCode).toBe(202);
      expect(response.body).toBe('');
    });

    it('should refuse a response', async () => {
      const { app } = start();

      const response = await app.inject({
        method: 'POST',
        url: '/mcp',
        headers: { 'mcp-protocol-version': '2026-07-28' },
        payload: { jsonrpc: '2.0', id: 1, result: {} },
      });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { code: -32_600 } });
    });

    it('should keep a stream alive while nothing happens on it', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      const { app, server } = start();

      const pending = post(app, {
        method: 'subscriptions/listen',
        params: { notifications: { toolsListChanged: true } },
      });
      await vi.waitFor(() => expect(server.status.pendingRequests).toBe(1));
      await vi.advanceTimersByTimeAsync(15_000);
      await server.close();
      const response = await pending;
      vi.useRealTimers();

      const [acknowledgement, comment, result] = response.body.split('\n\n', 3);
      expect(acknowledgement).toContain('subscriptions/acknowledged');
      expect(comment).toBe(':');
      expect(result).toContain('"id":1');
    });

    it('should only listen for a client that reads streams', async () => {
      const { app } = start();

      const response = await post(app, {
        method: 'subscriptions/listen',
        params: { notifications: {} },
        headers: { accept: 'application/json' },
      });

      expect(response.statusCode).toBe(406);
    });
  });

  describe('errors', () => {
    it.each<{
      problem: string;
      status: number;
      code: number;
      options: PostOptions;
    }>([
      {
        problem: 'an unknown method',
        status: 404,
        code: -32_601,
        options: { method: 'ping' },
      },
      {
        problem: 'a missing protocol version',
        status: 400,
        code: -32_602,
        options: {
          method: 'tools/list',
          meta: { [PROTOCOL_VERSION]: undefined },
        },
      },
      {
        problem: 'missing capabilities',
        status: 400,
        code: -32_602,
        options: {
          method: 'tools/list',
          meta: { [CLIENT_CAPABILITIES]: undefined },
        },
      },
      {
        problem: 'an unsupported protocol version',
        status: 400,
        code: -32_022,
        options: {
          method: 'tools/list',
          meta: { [PROTOCOL_VERSION]: '2099-01-01' },
          headers: { 'mcp-protocol-version': '2099-01-01' },
        },
      },
      {
        problem: 'a tool that does not exist',
        status: 200,
        code: -32_602,
        options: {
          method: 'tools/call',
          params: { name: 'none', arguments: {} },
        },
      },
    ])('should report $problem', async ({ status, code, options }) => {
      const { app } = start();

      const response = await post(app, options);

      expect(response.statusCode).toBe(status);
      expect(response.json()).toMatchObject({ id: 1, error: { code } });
    });

    it('should report a capability the client lacks', async () => {
      const { app } = start({
        handlers: {
          callTool: async () => ({
            resultType: 'input_required',
            inputRequests: { roots: { method: 'roots/list' } },
          }),
        },
      });

      const response = await post(app, {
        method: 'tools/call',
        params: { name: 'query', arguments: {} },
      });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({
        error: { code: -32_021, data: { requiredCapabilities: { roots: {} } } },
      });
    });

    it.each(['GET', 'DELETE'] as const)(
      'should not allow %s',
      async (method) => {
        const { app } = start();

        const response = await app.inject({
          method,
          url: '/mcp',
          headers: { 'mcp-protocol-version': '2026-07-28' },
        });

        expect(response.statusCode).toBe(405);
        expect(response.headers.allow).toBe('POST');
      },
    );

    it('should refuse requests from other origins', async () => {
      const { app } = start();

      const response = await post(app, {
        method: 'tools/list',
        headers: { origin: 'https://evil.example' },
      });

      expect(response.statusCode).toBe(403);
    });
  });

  describe('header validation', () => {
    const call = (
      toolArguments: unknown,
      headers: Record<string, string | undefined> = {},
    ): PostOptions => ({
      method: 'tools/call',
      params: { name: 'query', arguments: toolArguments },
      headers,
    });

    it.each<[string, PostOptions]>([
      [
        'a missing protocol version',
        {
          method: 'tools/list',
          headers: { 'mcp-protocol-version': undefined },
        },
      ],
      [
        'another protocol version',
        {
          method: 'tools/list',
          headers: { 'mcp-protocol-version': '2025-11-25' },
        },
      ],
      [
        'a missing method',
        { method: 'tools/list', headers: { 'mcp-method': undefined } },
      ],
      [
        'another method',
        { method: 'tools/list', headers: { 'mcp-method': 'tools/call' } },
      ],
      ['a missing name', call({}, { 'mcp-name': undefined })],
      ['another name', call({}, { 'mcp-name': 'drop' })],
      ['a malformed name', call({}, { 'mcp-name': '=?base64?!?=' })],
      ['a missing parameter', call({ region: 'eu' })],
      [
        'another parameter',
        call({ region: 'eu' }, { 'mcp-param-region': 'us' }),
      ],
      [
        'a parameter that is not in the body',
        call({}, { 'mcp-param-region': 'us' }),
      ],
      [
        'a malformed parameter that is not in the body',
        call({}, { 'mcp-param-region': '=?base64?!?=' }),
      ],
      ['another number', call({ limit: 5 }, { 'mcp-param-limit': '6' })],
      ['an empty number', call({ limit: 0 }, { 'mcp-param-limit': '' })],
    ])('should refuse a request whose headers have %s', async (_, options) => {
      const { app } = start({ handlers: { callTool } });
      callTool.mockClear();

      const response = await post(app, options);

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({
        id: 1,
        error: { code: -32_020 },
      });
      expect(callTool).not.toHaveBeenCalled();
    });

    it.each<[string, PostOptions]>([
      [
        'encoded values',
        call({ region: 'süd' }, { 'mcp-param-region': '=?base64?c8O8ZA==?=' }),
      ],
      [
        'a number written differently',
        call({ limit: 42 }, { 'mcp-param-limit': '42.0' }),
      ],
      ['null, which has no header', call({ region: null })],
      ['headers nobody asked for', call({}, { 'mcp-param-other': 'x' })],
    ])('should accept %s', async (_, options) => {
      const { app } = start({ handlers: { callTool } });

      const response = await post(app, options);

      expect(response.statusCode).toBe(200);
    });

    it('should look through all pages of a dynamic tool list', async () => {
      const listTools = vi.fn<ListTools>(async (params) =>
        params?.cursor
          ? { tools: [queryTool] }
          : { tools: [], nextCursor: 'page-2' },
      );
      const { app } = start({ handlers: { callTool, listTools } });

      const response = await post(app, call({ region: 'eu' }));

      expect(listTools).toHaveBeenCalledTimes(2);
      expect(response.json()).toMatchObject({ error: { code: -32_020 } });
    });

    it('should not look forever when a tool list repeats itself', async () => {
      const listTools = vi.fn<ListTools>(async () => ({
        tools: [],
        nextCursor: 'again',
      }));
      const { app } = start({ handlers: { callTool, listTools } });

      const response = await post(app, call({}));

      expect(response.statusCode).toBe(200);
      expect(listTools).toHaveBeenCalledTimes(2);
    });

    it('should fail when the tools cannot be listed', async () => {
      const { app } = start({
        handlers: {
          callTool,
          listTools: async () => {
            throw new Error('secret');
          },
        },
      });

      const response = await post(app, call({}));

      expect(response.statusCode).toBe(500);
      expect(response.json()).toMatchObject({
        id: 1,
        error: { code: -32_603, message: 'Internal Error' },
      });
    });
  });

  describe('cors', () => {
    it('should let browsers send tool parameters as headers', async () => {
      const { app } = start();

      const response = await app.inject({
        method: 'DELETE',
        url: '/mcp',
        headers: {
          'mcp-protocol-version': '2026-07-28',
          'access-control-request-headers':
            'mcp-method, mcp-param-region, x-other',
        },
      });

      const allowed = response.headers['access-control-allow-headers'];
      expect(allowed).toContain('Mcp-Name');
      expect(allowed).toContain('mcp-param-region');
      expect(allowed).not.toContain('x-other');
    });
  });
});
