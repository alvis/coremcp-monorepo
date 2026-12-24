import { META_KEYS } from '@coremcp/protocol';
import { McpServer } from '@coremcp/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HTTPTransport } from '#http';

import type { CallTool } from '@coremcp/server';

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
    signal?: AbortSignal,
  ): Promise<Response> =>
    fetch(endpoint, {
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
    const response = post('tools/call', { name: 'wait' }, controller.signal);
    await vi.waitFor(() => expect(callTool).toHaveBeenCalled());

    controller.abort();

    await expect(response).rejects.toThrow('aborted');
    await vi.waitFor(() => expect(server.status.pendingRequests).toBe(0));
  });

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
