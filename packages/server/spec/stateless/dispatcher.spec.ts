import { META_KEYS } from '@coremcp/protocol';
import { describe, expect, it, vi } from 'vitest';

import { McpServer } from '#server';

import { createConnection, createRequest, serverInfo } from './fixtures';

import type { JsonRpcMessage } from '@coremcp/protocol';

import type {
  CallTool,
  McpServerOptions,
  Subscribe,
  Unsubscribe,
} from '#types';

const tool = {
  name: 'echo',
  description: 'Echoes its input',
  inputSchema: { type: 'object', properties: {}, required: [] },
} as const;

const createServer = (options: Partial<McpServerOptions> = {}): McpServer =>
  new McpServer({ serverInfo, tools: [tool], ...options });

/**
 * sends one request to a server
 * @param server server under test
 * @param request request to send
 * @returns everything the client received
 */
const send = async (
  server: McpServer,
  request: JsonRpcMessage,
): Promise<JsonRpcMessage[]> => {
  const { context, sent } = createConnection();
  await server.handleMessage(request, context);

  return sent;
};

describe('cl:StatelessDispatcher', () => {
  describe('server/discover', () => {
    it('should describe the server', async () => {
      const server = createServer({
        instructions: 'Be kind',
        cacheHint: { ttlMs: 1000, cacheScope: 'public' },
      });

      const [response] = await send(server, createRequest('server/discover'));

      expect(response).toEqual({
        jsonrpc: '2.0',
        id: 1,
        result: {
          resultType: 'complete',
          supportedVersions: expect.arrayContaining([
            '2026-07-28',
            '2025-11-25',
          ]),
          capabilities: { logging: {}, tools: { listChanged: true } },
          instructions: 'Be kind',
          ttlMs: 1000,
          cacheScope: 'public',
          _meta: { [META_KEYS.SERVER_INFO]: serverInfo },
        },
      });
    });

    it('should leave out tasks, which are no longer part of the protocol', async () => {
      const server = createServer({ handlers: { getTask: vi.fn() } });

      const [response] = await send(server, createRequest('server/discover'));

      expect(server.capabilities).toHaveProperty('tasks');
      expect(response!.result!.capabilities).not.toHaveProperty('tasks');
    });

    it('should refuse a request without its metadata', async () => {
      const [response] = await send(createServer(), {
        jsonrpc: '2.0',
        id: 0,
        method: 'server/discover',
        params: {},
      });

      expect(response).toMatchObject({ id: 0, error: { code: -32_602 } });
    });
  });

  describe('requests answered by handlers', () => {
    it('should answer without creating a session', async () => {
      const server = createServer();

      const [response] = await send(server, createRequest('tools/list'));

      expect(response).toMatchObject({
        result: {
          resultType: 'complete',
          tools: [tool],
          ttlMs: 0,
          cacheScope: 'private',
        },
      });
      expect(server.status).toEqual({ pendingRequests: 0, totalSessions: 0 });
    });

    it('should tell the handler about the client', async () => {
      const callTool = vi.fn<CallTool>(async () => ({ content: [] }));
      const { context } = createConnection({ userId: 'user-1' });
      const clientInfo = { name: 'client', version: '2.0.0' };

      await createServer({ handlers: { callTool } }).handleMessage(
        createRequest('tools/call', {
          name: 'echo',
          arguments: { a: 1 },
          _meta: {
            [META_KEYS.CLIENT_INFO]: clientInfo,
            [META_KEYS.CLIENT_CAPABILITIES]: { roots: {} },
          },
        }),
        context,
      );

      const [params, { session, channelId }] = callTool.mock.calls[0]!;
      expect(params).toMatchObject({ name: 'echo', arguments: { a: 1 } });
      expect(channelId).toBe('channel-1');
      expect(session).toMatchObject({
        protocolVersion: '2026-07-28',
        userId: 'user-1',
        clientInfo,
      });
      expect(session.capabilities.client).toEqual({ roots: {} });
    });

    it('should ask for input and accept it with the next request', async () => {
      const callTool = vi.fn<CallTool>(async ({ inputResponses }) =>
        inputResponses
          ? { content: [{ type: 'text', text: 'done' }] }
          : {
              resultType: 'input_required',
              requestState: 'step-1',
              inputRequests: { roots: { method: 'roots/list' } },
            },
      );
      const server = createServer({ handlers: { callTool } });
      const _meta = { [META_KEYS.CLIENT_CAPABILITIES]: { roots: {} } };

      const [question] = await send(
        server,
        createRequest('tools/call', { name: 'echo', _meta }),
      );
      const [answer] = await send(
        server,
        createRequest(
          'tools/call',
          {
            name: 'echo',
            _meta,
            requestState: 'step-1',
            inputResponses: { roots: { roots: [] } },
          },
          2,
        ),
      );

      expect(question).toMatchObject({
        id: 1,
        result: { resultType: 'input_required', requestState: 'step-1' },
      });
      expect(answer).toMatchObject({
        id: 2,
        result: { resultType: 'complete', content: [{ text: 'done' }] },
      });
      expect(callTool.mock.calls[1]![0]).toMatchObject({
        requestState: 'step-1',
      });
    });

    it('should report a missing resource as invalid parameters', async () => {
      const [response] = await send(
        createServer({ resources: [] }),
        createRequest('resources/read', { uri: 'test://none' }),
      );

      expect(response).toMatchObject({
        error: { code: -32_602, data: { uri: 'test://none' } },
      });
    });

    it('should refuse parameters that do not match the schema', async () => {
      const [response] = await send(
        createServer(),
        createRequest('tools/call', { arguments: {} }),
      );

      expect(response).toMatchObject({ error: { code: -32_602 } });
    });

    it.each([
      'ping',
      'initialize',
      'logging/setLevel',
      'resources/subscribe',
      'tasks/get',
      'toString',
    ])('should not know the method %s', async (method) => {
      const [response] = await send(createServer(), createRequest(method));

      expect(response).toMatchObject({
        error: { code: -32_601, message: `Method not found: ${method}` },
      });
    });
  });

  describe('notifications about a request', () => {
    const callTool = vi.fn<CallTool>(async (_, { session }) => {
      await session.notify({
        method: 'notifications/progress',
        params: { progressToken: 'p', progress: 1 },
      });
      await session.sendLog('info', 'quiet');
      await session.sendLog('error', 'loud');
      await session.notify({ method: 'notifications/tools/list_changed' });

      return { content: [] };
    });

    it('should send progress ahead of the response and keep logs back', async () => {
      const sent = await send(
        createServer({ handlers: { callTool } }),
        createRequest('tools/call', { name: 'echo' }),
      );

      expect(sent).toEqual([
        expect.objectContaining({ method: 'notifications/progress' }),
        expect.objectContaining({ id: 1 }),
      ]);
    });

    it('should send logs from the level the request asks for', async () => {
      const sent = await send(
        createServer({ handlers: { callTool } }),
        createRequest('tools/call', {
          name: 'echo',
          _meta: { [META_KEYS.LOG_LEVEL]: 'warning' },
        }),
      );

      expect(
        sent.filter(({ method }) => method === 'notifications/message'),
      ).toEqual([
        expect.objectContaining({
          params: expect.objectContaining({ level: 'error', data: 'loud' }),
        }),
      ]);
    });

    it('should send nothing after the response', async () => {
      const late = Promise.withResolvers<undefined>();
      const callToolLate = vi.fn<CallTool>(async (_, { session }) => {
        void late.promise.then(async () =>
          session.notify({
            method: 'notifications/progress',
            params: { progressToken: 'p', progress: 2 },
          }),
        );

        return { content: [] };
      });
      const sent = await send(
        createServer({ handlers: { callTool: callToolLate } }),
        createRequest('tools/call', { name: 'echo' }),
      );

      late.resolve(undefined);
      await new Promise(setImmediate);

      expect(sent).toEqual([expect.objectContaining({ id: 1 })]);
    });

    it('should report an error when the response cannot be sent', async () => {
      const write = vi
        .fn<(message: JsonRpcMessage) => Promise<void>>()
        .mockRejectedValueOnce(new TypeError('cannot serialize a BigInt'))
        .mockResolvedValue(undefined);
      const { context } = createConnection({ write });

      await createServer().handleMessage(createRequest('tools/list'), context);

      expect(write).toHaveBeenLastCalledWith(
        expect.objectContaining({ id: 1, error: expect.anything() }),
      );
    });

    it('should answer even when a notification cannot be sent', async () => {
      const log = vi.fn();
      const write = vi
        .fn<(message: JsonRpcMessage) => Promise<void>>()
        .mockRejectedValueOnce(new Error('broken'))
        .mockResolvedValue(undefined);
      const { context } = createConnection({ write });

      await createServer({ handlers: { callTool }, log }).handleMessage(
        createRequest('tools/call', { name: 'echo' }),
        context,
      );

      expect(write).toHaveBeenLastCalledWith(
        expect.objectContaining({ id: 1, result: expect.anything() }),
      );
      expect(log).toHaveBeenCalledWith(
        'error',
        'failed to send a notification',
        expect.objectContaining({ method: 'notifications/progress' }),
      );
    });
  });

  describe('cancellation', () => {
    /**
     * starts a tool call that only ends once it is cancelled
     * @returns connection, server and the pending call
     */
    const startCall = (): {
      server: McpServer;
      connection: ReturnType<typeof createConnection>;
      call: Promise<void>;
    } => {
      const callTool = vi.fn<CallTool>(async (_, { abort }) => {
        await new Promise((resolve) => {
          abort.addEventListener('abort', resolve);
        });

        return { content: [] };
      });
      const server = createServer({ handlers: { callTool } });
      const connection = createConnection();

      return {
        server,
        connection,
        call: server.handleMessage(
          createRequest('tools/call', { name: 'echo' }),
          connection.context,
        ),
      };
    };

    const cancel = (requestId?: number | string): JsonRpcMessage => ({
      jsonrpc: '2.0',
      method: 'notifications/cancelled',
      ...(requestId !== undefined && { params: { requestId } }),
    });

    it('should stop a request and send nothing further', async () => {
      const { server, connection, call } = startCall();

      await vi.waitFor(() => expect(server.status.pendingRequests).toBe(1));
      await server.handleMessage(cancel(1), connection.context);
      await call;

      expect(connection.sent).toEqual([]);
      expect(server.status.pendingRequests).toBe(0);
    });

    it('should stop a request when its client disconnects', async () => {
      const { server, connection, call } = startCall();

      await vi.waitFor(() => expect(server.status.pendingRequests).toBe(1));
      connection.disconnect();
      await call;

      expect(connection.sent).toEqual([]);
    });

    it('should not stop a request of another connection or another id', async () => {
      const { server, connection, call } = startCall();
      const other = createConnection({ channelId: 'channel-2' });

      await vi.waitFor(() => expect(server.status.pendingRequests).toBe(1));
      await server.handleMessage(cancel(1), other.context);
      await server.handleMessage(cancel('1'), connection.context);
      await server.handleMessage(cancel(), connection.context);

      expect(server.status.pendingRequests).toBe(1);

      connection.disconnect();
      await call;
    });
  });

  describe('subscriptions/listen', () => {
    const listen = (notifications: Record<string, unknown>): JsonRpcMessage =>
      createRequest('subscriptions/listen', { notifications }, 'sub');

    it('should send only the changes a client asked for until the server closes', async () => {
      const server = createServer({ resources: [] });
      const { context, sent } = createConnection();
      const _meta = { [META_KEYS.SUBSCRIPTION_ID]: 'sub' };

      const stream = server.handleMessage(
        listen({
          toolsListChanged: true,
          promptsListChanged: true,
          resourceSubscriptions: ['test://1'],
        }),
        context,
      );
      await vi.waitFor(() => expect(sent).toHaveLength(1));

      await server.notifyListChanged('tools');
      await server.notifyListChanged('resources');
      await server.notifyListChanged('prompts');
      await server.notifyResourceUpdate('test://1');
      await server.notifyResourceUpdate('test://2');
      await server.close();
      await stream;

      expect(sent).toEqual([
        {
          jsonrpc: '2.0',
          method: 'notifications/subscriptions/acknowledged',
          params: {
            _meta,
            // the server has no prompts whose changes could be sent
            notifications: {
              toolsListChanged: true,
              resourceSubscriptions: ['test://1'],
            },
          },
        },
        {
          jsonrpc: '2.0',
          method: 'notifications/tools/list_changed',
          params: { _meta },
        },
        {
          jsonrpc: '2.0',
          method: 'notifications/resources/updated',
          params: { uri: 'test://1', _meta },
        },
        {
          jsonrpc: '2.0',
          id: 'sub',
          result: {
            resultType: 'complete',
            _meta: { ..._meta, [META_KEYS.SERVER_INFO]: serverInfo },
          },
        },
      ]);
    });

    it('should tell every list apart', async () => {
      const server = createServer({ prompts: [], resources: [] });
      const { context, sent, disconnect } = createConnection();

      const stream = server.handleMessage(
        listen({ promptsListChanged: true, resourcesListChanged: true }),
        context,
      );
      await vi.waitFor(() => expect(sent).toHaveLength(1));

      await server.notifyListChanged('prompts');
      await server.notifyListChanged('resources');
      await server.notifyResourceUpdate('test://1');
      disconnect();
      await stream;

      expect(sent.map(({ method }) => method)).toEqual([
        'notifications/subscriptions/acknowledged',
        'notifications/prompts/list_changed',
        'notifications/resources/list_changed',
      ]);
    });

    it('should stop a stream when its client cancels it', async () => {
      const server = createServer();
      const { context, sent } = createConnection();

      const stream = server.handleMessage(
        listen({ toolsListChanged: true }),
        context,
      );
      await vi.waitFor(() => expect(sent).toHaveLength(1));
      await server.handleMessage(
        {
          jsonrpc: '2.0',
          method: 'notifications/cancelled',
          params: { requestId: 'sub' },
        },
        context,
      );
      await stream;
      await server.notifyListChanged('tools');

      expect(sent).toHaveLength(1);
    });

    it('should not open a stream for a client that is already gone', async () => {
      const server = createServer();
      const { context, sent, disconnect } = createConnection();
      disconnect();

      await server.handleMessage(listen({ toolsListChanged: true }), context);

      expect(sent).toEqual([]);
      expect(server.status.pendingRequests).toBe(0);
    });

    it('should leave each resource to the handlers of the server', async () => {
      const subscribe = vi.fn<Subscribe>(async ({ uri }, { session }) => {
        await session.notify({
          method: 'notifications/progress',
          params: { progressToken: 1, progress: 1 },
        });

        if (uri !== `test://${session.userId}`) {
          throw new Error('denied');
        }

        return {};
      });
      const unsubscribe = vi.fn<Unsubscribe>(async () => ({}));
      const server = createServer({
        resources: [],
        handlers: { subscribe, unsubscribe },
      });
      const { context, sent, disconnect } = createConnection({
        userId: 'alice',
      });

      const stream = server.handleMessage(
        listen({
          resourceSubscriptions: ['test://alice', 'test://bob', 'test://alice'],
        }),
        context,
      );
      await vi.waitFor(() => expect(sent).toHaveLength(1));
      await server.notifyResourceUpdate('test://bob');
      await server.notifyResourceUpdate('test://alice');
      const releasedEarly = unsubscribe.mock.calls.length;
      disconnect();
      await stream;

      expect(sent.map(({ params }) => params)).toEqual([
        expect.objectContaining({
          notifications: { resourceSubscriptions: ['test://alice'] },
        }),
        expect.objectContaining({ uri: 'test://alice' }),
      ]);
      expect(subscribe).toHaveBeenCalledTimes(2);
      expect(releasedEarly).toBe(0);
      expect(unsubscribe.mock.calls.map(([params]) => params)).toEqual([
        { uri: 'test://alice' },
      ]);
    });

    it('should give up subscribing when the server closes', async () => {
      const subscribe = vi.fn<Subscribe>(
        async (_, { abort }) =>
          new Promise((__, reject) => {
            abort.addEventListener('abort', () => reject(new Error('stop')));
          }),
      );
      const server = createServer({ resources: [], handlers: { subscribe } });
      const { context, sent } = createConnection();

      const stream = server.handleMessage(
        listen({ resourceSubscriptions: ['test://slow'] }),
        context,
      );
      await vi.waitFor(() => expect(subscribe).toHaveBeenCalled());
      await server.close();
      await stream;

      expect(sent.at(-1)).toEqual(expect.objectContaining({ id: 'sub' }));
    });

    it('should let a server unsubscribe after the client has left', async () => {
      const log = vi.fn();
      const unsubscribe = vi.fn<Unsubscribe>(async (_, { abort }) => {
        abort.throwIfAborted();
        throw new Error('upstream is down');
      });
      const server = createServer({
        resources: [],
        handlers: { subscribe: async () => ({}), unsubscribe },
        log,
      });
      const { context, sent, disconnect } = createConnection();
      const stream = server.handleMessage(
        listen({ resourceSubscriptions: ['test://a'] }),
        context,
      );
      await vi.waitFor(() => expect(sent).toHaveLength(1));

      disconnect();
      await stream;

      await vi.waitFor(() => {
        expect(log).toHaveBeenCalledWith(
          'error',
          'failed to unsubscribe from test://a',
          expect.objectContaining({
            error: expect.objectContaining({ message: 'upstream is down' }),
          }),
        );
      });
    });

    it('should end a stream that is still being opened when the server closes', async () => {
      const server = createServer();
      const { context, sent } = createConnection();

      const stream = server.handleMessage(
        listen({ toolsListChanged: true }),
        context,
      );
      await server.close();
      await stream;

      expect(sent).toEqual([
        expect.objectContaining({
          method: 'notifications/subscriptions/acknowledged',
        }),
        expect.objectContaining({ id: 'sub' }),
      ]);
    });

    it('should keep other streams open when one breaks', async () => {
      const server = createServer();
      const broken = createConnection({
        channelId: 'broken',
        write: vi
          .fn<(message: JsonRpcMessage) => Promise<void>>()
          .mockResolvedValueOnce(undefined)
          .mockRejectedValue(new Error('broken')),
      });
      const healthy = createConnection();

      const streams = [broken, healthy].map(async ({ context }) =>
        server.handleMessage(listen({ toolsListChanged: true }), context),
      );
      await vi.waitFor(() => expect(healthy.sent).toHaveLength(1));
      await server.notifyListChanged('tools');
      broken.disconnect();
      healthy.disconnect();
      await Promise.all(streams);

      expect(healthy.sent).toHaveLength(2);
    });
  });
});
