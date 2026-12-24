/**
 * @module spec/stateless/connector
 * @file tests for McpConnector talking to a server without a session
 */

import { JSONRPC_VERSION } from '@coremcp/protocol';
import { describe, expect, it, vi } from 'vitest';

import { createConnector } from '../fixtures/connector';
import { testClientInfo, testInitializeResult } from '../fixtures/test-data';

import type {
  JsonRpcMessage,
  JsonRpcRequestData,
  JsonRpcRequestEnvelope,
} from '@coremcp/protocol';

import type { TestConnector, TestConnectorParams } from '../fixtures/connector';

type Responder = (
  request: JsonRpcRequestEnvelope,
) => Pick<JsonRpcMessage, 'error'> | Pick<JsonRpcMessage, 'result'> | undefined;

const testServerInfo = { name: 'stateless-server', version: '2.0.0' };

const discovery = {
  resultType: 'complete',
  supportedVersions: ['2026-07-28', '2025-11-25'],
  capabilities: {
    tools: { listChanged: true },
    resources: { subscribe: true },
  },
  instructions: 'be kind',
  _meta: { 'io.modelcontextprotocol/serverInfo': testServerInfo },
};

/**
 * creates a connector whose server answers without a session
 * @param responders answers by method, beyond discovery and listening
 * @param overrides parameters that differ from the default connector
 * @returns connector that is not connected yet
 */
const createStatelessConnector = (
  responders: Record<string, Responder> = {},
  overrides: Partial<TestConnectorParams> = {},
): TestConnector => {
  const answers = new Map<string, Responder>([
    ['server/discover', () => ({ result: discovery })],
    ...Object.entries(responders),
  ]);

  const connector = createConnector({
    protocol: 'auto',
    onNotification: vi.fn(),
    onTransportSend: async (message) => {
      const { id, method, params } = message;

      if (id === undefined || method === undefined) {
        return;
      }

      await Promise.resolve(); // no server answers before the request is sent

      if (method === 'subscriptions/listen' && !answers.has(method)) {
        await connector.receiveMessage({
          jsonrpc: JSONRPC_VERSION,
          method: 'notifications/subscriptions/acknowledged',
          params: {
            _meta: { 'io.modelcontextprotocol/subscriptionId': id },
            notifications: params?.notifications,
          },
        });

        return;
      }

      const answer = answers.get(method)?.(message);
      if (answer) {
        await connector.receiveMessage({
          jsonrpc: JSONRPC_VERSION,
          id,
          ...answer,
        } as JsonRpcMessage);
      }
    },
    ...overrides,
  });

  return connector;
};

/**
 * lists the methods sent so far
 * @param connector connector that sent them
 * @returns methods in the order they were sent
 */
const listMethods = (connector: TestConnector) =>
  connector.sentMessages.map(({ method }) => method);

/**
 * finds the requests sent so far for a method
 * @param connector connector that sent them
 * @param method method to look for
 * @returns requests in the order they were sent
 */
const findRequests = (connector: TestConnector, method: string) =>
  connector.sentMessages.filter(
    (message) => message.method === method,
  ) as Array<
    JsonRpcRequestEnvelope<{ method: string; params: JsonRpcRequestData }>
  >;

describe('cl:McpConnector (without a session)', () => {
  describe('mt:connect', () => {
    it('should report the server in the form a session opens with', async () => {
      const connector = createStatelessConnector();

      const result = await connector.connect();

      expect(result).toEqual({
        protocolVersion: '2026-07-28',
        capabilities: discovery.capabilities,
        serverInfo: testServerInfo,
        instructions: 'be kind',
      });
      expect(connector.info).toEqual(
        expect.objectContaining({
          isConnected: true,
          protocolVersion: '2026-07-28',
        }),
      );
      expect(listMethods(connector)).not.toContain('initialize');
    });

    it('should name a server that does not introduce itself', async () => {
      const connector = createStatelessConnector({
        'server/discover': () => ({ result: { ...discovery, _meta: {} } }),
      });

      const { serverInfo } = await connector.connect();

      expect(serverInfo).toEqual({
        name: 'test-connector',
        version: 'unknown',
      });
    });

    it('should open a session when the server does not know discovery', async () => {
      const connector = createStatelessConnector({
        'server/discover': () => ({
          error: { code: -32_601, message: 'Method not found' },
        }),
        'initialize': () => ({ result: testInitializeResult }),
      });

      const result = await connector.connect();
      await vi.waitFor(() => {
        expect(listMethods(connector)).toEqual([
          'server/discover',
          'initialize',
          'notifications/initialized',
        ]);
      });

      expect(result).toEqual(testInitializeResult);
    });

    it('should open a session when the server only offers older versions', async () => {
      const connector = createStatelessConnector({
        'server/discover': () => ({
          result: { ...discovery, supportedVersions: ['2025-11-25'] },
        }),
        'initialize': () => ({ result: testInitializeResult }),
      });

      expect(await connector.connect()).toEqual(testInitializeResult);
    });

    it('should open a session when discovery makes the server go away', async () => {
      const onTransportConnect = vi.fn(async () => undefined);
      const connector = createStatelessConnector(
        {
          'server/discover': () => {
            connector.closeTransport(new Error('exited with code 1'));

            return undefined;
          },
          'initialize': () => ({ result: testInitializeResult }),
        },
        { onTransportConnect },
      );

      expect(await connector.connect()).toEqual(testInitializeResult);

      expect(connector.info.isConnected).toBe(true);
      expect(onTransportConnect).toHaveBeenCalledTimes(2);
      expect(listMethods(connector).slice(0, 2)).toEqual([
        'server/discover',
        'initialize',
      ]);
    });

    it('should give up when the server goes away again', async () => {
      const leave = () => {
        connector.closeTransport(new Error('exited with code 1'));

        return undefined;
      };
      const connector = createStatelessConnector({
        'server/discover': leave,
        'initialize': leave,
      });

      await expect(connector.connect()).rejects.toThrow('exited with code 1');

      expect(listMethods(connector)).toEqual(['server/discover', 'initialize']);
      expect(connector.info.isConnected).toBe(false);
    });

    it('should not try a session after disconnecting', async () => {
      const connector = createStatelessConnector({
        'server/discover': () => undefined,
      });

      const failure = expect(connector.connect()).rejects.toThrow(
        'Disconnection initiated',
      );
      await vi.waitFor(() => {
        expect(connector.sentMessages).toHaveLength(1);
      });
      await connector.disconnect();
      await failure;

      expect(listMethods(connector)).toEqual(['server/discover']);
    });
  });

  describe('mt:sendRequest', () => {
    it('should describe the client on every request', async () => {
      const connector = createStatelessConnector(
        { 'tools/list': () => ({ result: { tools: [] } }) },
        {
          capabilities: {
            elicitation: { form: {} },
            roots: { listChanged: true },
            tasks: { list: {} },
          },
        },
      );
      await connector.connect();

      await connector.listTools();

      const [request] = findRequests(connector, 'tools/list');
      expect(request!.params._meta).toEqual({
        'progressToken': request!.id,
        'io.modelcontextprotocol/protocolVersion': '2026-07-28',
        'io.modelcontextprotocol/clientInfo': testClientInfo,
        'io.modelcontextprotocol/clientCapabilities': {
          elicitation: { form: {} },
          roots: {},
        },
      });
    });

    it('should answer questions of the server and finish the request', async () => {
      const question = {
        method: 'elicitation/create',
        params: {
          message: 'Which day?',
          requestedSchema: { type: 'object', properties: {} },
        },
      };
      const answer = { action: 'accept', content: { day: 'Monday' } };
      const onRequest = vi.fn().mockResolvedValue({ result: answer });
      const connector = createStatelessConnector(
        {
          'tools/call': ({ params }) => ({
            result: params?.inputResponses
              ? { content: [{ type: 'text', text: 'booked' }] }
              : {
                  resultType: 'input_required',
                  inputRequests: { day: question },
                  requestState: 'step-1',
                },
          }),
        },
        { onRequest },
      );
      await connector.connect();

      const result = await connector.callTool('book', { city: 'Oslo' });

      expect(result).toEqual({ content: [{ type: 'text', text: 'booked' }] });
      expect(onRequest).toHaveBeenCalledExactlyOnceWith(question);

      const calls = findRequests(connector, 'tools/call');
      expect(calls).toHaveLength(2);
      expect(calls[1]!.id).not.toBe(calls[0]!.id);
      expect(calls[1]!.params).toEqual(
        expect.objectContaining({
          name: 'book',
          inputResponses: { day: answer },
          requestState: 'step-1',
        }),
      );
    });

    it('should ask for log messages with every request once a level is set', async () => {
      const connector = createStatelessConnector({
        'tools/list': () => ({ result: { tools: [] } }),
      });
      await connector.connect();

      await connector.setLogLevel('warning');
      await connector.listTools();

      expect(listMethods(connector)).not.toContain('logging/setLevel');
      const [request] = findRequests(connector, 'tools/list');
      expect(request!.params._meta).toEqual(
        expect.objectContaining({
          'io.modelcontextprotocol/logLevel': 'warning',
        }),
      );
    });

    it('should check the health of the server by discovery', async () => {
      const connector = createStatelessConnector();
      await connector.connect();
      connector.clearSentMessages();

      await connector.ping();

      expect(listMethods(connector)).toEqual(['server/discover']);
    });

    it('should refuse tasks, which need a session', async () => {
      const connector = createStatelessConnector();
      await connector.connect();

      await expect(connector.listTasks()).rejects.toThrow('need a session');
      await expect(
        connector.callTool('book', {}, { ttl: 1000 }),
      ).rejects.toThrow('need a session');
    });
  });

  describe('mt:sendNotification', () => {
    it('should skip notifications that only matter within a session', async () => {
      const connector = createStatelessConnector();
      await connector.connect();
      connector.clearSentMessages();

      await connector.sendNotification('notifications/roots/list_changed');

      expect(connector.sentMessages).toEqual([]);
    });

    it('should pass on that a request is no longer needed', async () => {
      const connector = createStatelessConnector();
      await connector.connect();

      await connector.sendNotification('notifications/cancelled', {
        requestId: 7,
        reason: 'changed my mind',
      });

      expect(connector.sentMessages.at(-1)).toEqual({
        jsonrpc: JSONRPC_VERSION,
        method: 'notifications/cancelled',
        params: { requestId: 7, reason: 'changed my mind' },
      });
    });
  });

  describe('change notifications', () => {
    it('should listen for changes the server announces', async () => {
      const onNotification = vi.fn().mockResolvedValue(undefined);
      const connector = createStatelessConnector({}, { onNotification });
      await connector.connect();
      await vi.waitFor(() => {
        expect(listMethods(connector)).toContain('subscriptions/listen');
      });
      const [listen] = findRequests(connector, 'subscriptions/listen');

      const change = {
        method: 'notifications/tools/list_changed',
        params: {
          _meta: { 'io.modelcontextprotocol/subscriptionId': listen!.id },
        },
      };
      await connector.receiveMessage({
        jsonrpc: JSONRPC_VERSION,
        ...change,
      } as JsonRpcMessage);

      expect(listen!.params.notifications).toEqual({ toolsListChanged: true });
      expect(onNotification).toHaveBeenCalledExactlyOnceWith(change);
    });

    it('should not listen when nobody wants notifications', async () => {
      const connector = createStatelessConnector(
        {},
        { onNotification: undefined },
      );

      await connector.connect();

      expect(listMethods(connector)).toEqual(['server/discover']);
    });

    it('should stay connected when the server refuses to send changes', async () => {
      const log = vi.fn();
      const connector = createStatelessConnector(
        {
          'subscriptions/listen': () => ({
            error: { code: -32_601, message: 'Method not found' },
          }),
        },
        { log },
      );

      await connector.connect();
      await vi.waitFor(() => {
        expect(log).toHaveBeenCalledWith(
          'warn',
          'Changes to lists will not be noticed',
          expect.anything(),
        );
      });

      expect(connector.info.isConnected).toBe(true);
    });

    it('should replace the stream when the wanted resources change', async () => {
      const connector = createStatelessConnector();
      await connector.connect();

      await connector.subscribeToResource('file:///a');
      await connector.subscribeToResource('file:///b');
      await connector.unsubscribeFromResource('file:///a');

      const filters = findRequests(connector, 'subscriptions/listen').map(
        ({ params }) => params.notifications,
      );
      expect(filters).toEqual([
        { toolsListChanged: true },
        { toolsListChanged: true, resourceSubscriptions: ['file:///a'] },
        {
          toolsListChanged: true,
          resourceSubscriptions: ['file:///a', 'file:///b'],
        },
        { toolsListChanged: true, resourceSubscriptions: ['file:///b'] },
      ]);
      expect(findRequests(connector, 'notifications/cancelled')).toHaveLength(
        3,
      );
    });

    it('should fail when the server does not announce updates of a resource', async () => {
      const connector = createStatelessConnector({
        'subscriptions/listen': ({ id }) => {
          void connector.receiveMessage({
            jsonrpc: JSONRPC_VERSION,
            method: 'notifications/subscriptions/acknowledged',
            params: {
              _meta: { 'io.modelcontextprotocol/subscriptionId': id },
              notifications: {},
            },
          });

          return undefined;
        },
      });
      await connector.connect();

      await expect(connector.subscribeToResource('file:///a')).rejects.toThrow(
        'does not announce updates of file:///a',
      );
      expect(
        findRequests(connector, 'subscriptions/listen').at(-1)!.params
          .notifications,
      ).toEqual({ toolsListChanged: true, resourceSubscriptions: [] });
    });

    it('should report everything watched as changed after losing the stream', async () => {
      vi.useFakeTimers();
      const onNotification = vi.fn().mockResolvedValue(undefined);
      const connector = createStatelessConnector(
        {
          'server/discover': () => ({
            result: {
              ...discovery,
              capabilities: {
                prompts: { listChanged: true },
                resources: { listChanged: true, subscribe: true },
                tools: { listChanged: true },
              },
            },
          }),
        },
        { onNotification },
      );
      await connector.connect();
      await connector.subscribeToResource('file:///a');
      const listen = findRequests(connector, 'subscriptions/listen').at(-1)!;

      await connector.receiveMessage({
        jsonrpc: JSONRPC_VERSION,
        id: listen.id,
        result: { resultType: 'complete' },
      });
      await vi.runAllTimersAsync();
      vi.useRealTimers();

      expect(onNotification.mock.calls.flat()).toEqual([
        { method: 'notifications/prompts/list_changed' },
        { method: 'notifications/resources/list_changed' },
        { method: 'notifications/tools/list_changed' },
        {
          method: 'notifications/resources/updated',
          params: { uri: 'file:///a' },
        },
      ]);
    });
  });
});
