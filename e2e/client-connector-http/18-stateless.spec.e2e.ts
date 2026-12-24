/**
 * tests for HttpMcpConnector requests without a session
 *
 * runs against the coremcp test server, which serves clients with and without
 * a session side by side.
 * @see https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning
 */

import { afterEach, describe, expect, inject, it, vi } from 'vitest';

import { createServerHttpClientContext } from '../fixtures/index';
import { TEST_SERVER_INFO } from '../fixtures/test-server';

import type { OnNotification, OnRequest } from '@coremcp/client';

import type { ServerHttpClientContext } from '../fixtures/index';

describe('client-connector-http / 18-stateless', () => {
  let context: ServerHttpClientContext;

  afterEach(async () => {
    await context.teardown();
  });

  it('should prefer going without a session', async () => {
    context = await createServerHttpClientContext({
      port: inject('coreMcpPort'),
      protocol: 'auto',
    });

    const result = await context.connector.connect();

    expect(result).toMatchObject({
      protocolVersion: '2026-07-28',
      serverInfo: TEST_SERVER_INFO,
      capabilities: { tools: { listChanged: true } },
    });
  });

  it('should open a session when asked to', async () => {
    context = await createServerHttpClientContext({
      port: inject('coreMcpPort'),
      protocol: 'session',
    });

    const result = await context.connector.connect();

    expect(result.protocolVersion).toBe('2025-11-25');
  });

  it('should list, read and call as within a session', async () => {
    context = await createServerHttpClientContext({
      port: inject('coreMcpPort'),
      protocol: 'stateless',
    });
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
    context = await createServerHttpClientContext({
      port: inject('coreMcpPort'),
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
    context = await createServerHttpClientContext({
      port: inject('coreMcpPort'),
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

  it('should keep changes private to the one who listens', async () => {
    const onNotification = vi.fn<OnNotification>().mockResolvedValue(undefined);
    context = await createServerHttpClientContext({
      port: inject('coreMcpPort'),
      protocol: 'stateless',
      onNotification,
    });
    const { connector } = context;
    await connector.connect();
    await connector.subscribeToResource('test://text/1');

    await connector.callTool('trigger-resource-updated', {
      uri: 'test://text/2',
    });
    await connector.ping();

    expect(onNotification).not.toHaveBeenCalledWith(
      expect.objectContaining({ method: 'notifications/resources/updated' }),
    );
  });
});
