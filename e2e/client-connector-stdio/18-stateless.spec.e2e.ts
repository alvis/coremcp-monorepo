/**
 * tests for StdioConnector requests without a session
 *
 * runs against the coremcp test server, which serves clients with and without
 * a session side by side.
 * @see https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning
 */

import { StdioConnector } from '@coremcp/client-stdio';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createServerStdioClientContext } from '../fixtures/index';
import { TEST_SERVER_INFO } from '../fixtures/test-server';

import type { OnNotification, OnRequest } from '@coremcp/client';

import type { ServerStdioClientContext } from '../fixtures/index';

/** server that exits when its first message doesn't open a session */
const IMPATIENT_SERVER = `
  const lines = require('node:readline').createInterface({ input: process.stdin });
  lines.once('line', (line) => {
    const { id, method } = JSON.parse(line);
    if (method !== 'initialize') {
      const error = { code: -32601, message: 'Method not found' };
      console.log(JSON.stringify({ jsonrpc: '2.0', id, error }));
      process.exit(1);
    }
    const serverInfo = { name: 'impatient', version: '1.0.0' };
    const result = { protocolVersion: '2025-06-18', capabilities: {}, serverInfo };
    console.log(JSON.stringify({ jsonrpc: '2.0', id, result }));
  });
`;

describe('client-connector-stdio / 18-stateless', () => {
  let context: ServerStdioClientContext | undefined;

  afterEach(async () => {
    await context?.teardown();
    context = undefined;
  });

  it.each([
    ['', 0],
    [' before a busy client noticed', 200],
  ])(
    'should start a server again that exits on discovery%s',
    async (_, delay) => {
      const connector = new StdioConnector({
        name: 'impatient',
        command: process.execPath,
        args: ['-e', IMPATIENT_SERVER],
        log: (__, message) => {
          if (message === 'sending a request to the server') {
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delay);
          }
        },
        clientInfo: { name: 'client', version: '1.0.0' },
        capabilities: {},
      });

      const { serverInfo } = await connector.connect();

      expect(serverInfo.name).toBe('impatient');
      expect(connector.info.isConnected).toBe(true);

      await connector.disconnect();
    },
  );

  it('should report a server that closes its input', async () => {
    const connector = new StdioConnector({
      name: 'closed',
      command: 'sh',
      args: ['-c', 'exec 0<&-; sleep 0.2; exit 3'],
      clientInfo: { name: 'client', version: '1.0.0' },
      capabilities: {},
    });

    await expect(connector.connect()).rejects.toThrow();
    expect(connector.info.isConnected).toBe(false);
  });

  it('should prefer going without a session', async () => {
    context = createServerStdioClientContext({ protocol: 'auto' });

    const result = await context.connector.connect();

    expect(result).toMatchObject({
      protocolVersion: '2026-07-28',
      serverInfo: TEST_SERVER_INFO,
      capabilities: { tools: { listChanged: true } },
    });
  });

  it('should open a session when asked to', async () => {
    context = createServerStdioClientContext({ protocol: 'session' });

    const result = await context.connector.connect();

    expect(result.protocolVersion).toBe('2025-11-25');
  });

  it('should list, read and call as within a session', async () => {
    context = createServerStdioClientContext({ protocol: 'stateless' });
    const { connector } = context;
    await connector.connect();

    const tools = await connector.listTools();
    const resources = await connector.listResources();
    const result = await connector.callTool('echo', { text: 'hi' });
    await connector.ping();

    expect(tools.length).toBeGreaterThan(0);
    expect(resources.length).toBeGreaterThan(0);
    expect(result).toMatchObject({
      content: [{ type: 'text', text: expect.stringContaining('hi') }],
    });
  });

  it('should answer a question the server asks during a call', async () => {
    const onRequest = vi.fn<OnRequest>().mockResolvedValue({
      result: { action: 'accept', content: { value: 'blue' } },
    });
    context = createServerStdioClientContext({
      protocol: 'stateless',
      capabilities: { elicitation: { form: {} } },
      onRequest,
    });
    await context.connector.connect();

    const result = await context.connector.callTool('trigger-elicitation');

    expect(onRequest).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ method: 'elicitation/create' }),
    );
    expect(result).toMatchObject({
      content: [{ text: expect.stringContaining('"value":"blue"') }],
    });
  });

  it('should hear about changes to lists and resources', async () => {
    const onNotification = vi.fn<OnNotification>().mockResolvedValue(undefined);
    context = createServerStdioClientContext({
      protocol: 'stateless',
      onNotification,
    });
    const { connector } = context;
    await connector.connect();
    await connector.subscribeToResource('test://text/1');

    await connector.callTool('trigger-list-changed');
    await connector.callTool('trigger-resource-updated', {
      uri: 'test://text/1',
    });

    await vi.waitFor(() => {
      expect(onNotification.mock.calls.map(([{ method }]) => method)).toEqual([
        'notifications/tools/list_changed',
        'notifications/resources/updated',
      ]);
    });

    await connector.unsubscribeFromResource('test://text/1');
    await connector.callTool('trigger-resource-updated', {
      uri: 'test://text/1',
    });
    await connector.ping();

    expect(onNotification).toHaveBeenCalledTimes(2);
  });
});
