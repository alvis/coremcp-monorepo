import { afterEach, describe, expect, it, vi } from 'vitest';

import { HttpMcpConnector } from '#connector';
import { READY_TIMEOUT_MS } from '#constants/time';

import type { JsonRpcRequestEnvelope } from '@coremcp/protocol';

import type { TokenStore } from '#oauth';

const RESULTS: Record<string, object> = {
  'initialize': {
    protocolVersion: '2025-11-25',
    capabilities: { tools: {} },
    serverInfo: { name: 'test-server', version: '1.0.0' },
  },
  'tools/call': { content: [] },
};

const openStream = vi.fn<(signal?: AbortSignal | null) => Promise<Response>>();
const receive = vi.fn<(method: string) => Promise<void> | void>();

/**
 * answers like a server that gives every client a session
 * @param _ address of the server
 * @param init request to answer
 * @returns the response of the server
 */
const fetch: typeof globalThis.fetch = async (_, init) => {
  if (init?.method === 'GET') {
    return openStream(init.signal);
  }
  if (init?.method !== 'POST') {
    return new Response();
  }

  const { id, method } = JSON.parse(
    init.body as string,
  ) as Partial<JsonRpcRequestEnvelope> & { method: string };
  await receive(method);

  return id === undefined
    ? new Response(null, { status: 202 })
    : Response.json(
        { jsonrpc: '2.0', id, result: RESULTS[method] },
        { headers: { 'Mcp-Session-Id': 'session' } },
      );
};

/**
 * creates a client for the server above
 * @param onConnect called once the client is connected
 * @returns client that is not connected yet
 */
function createConnector(onConnect?: () => void): HttpMcpConnector {
  return new HttpMcpConnector({
    name: 'test',
    url: 'https://mcp.example.com/mcp',
    clientInfo: { name: 'test-client', version: '1.0.0' },
    capabilities: {},
    protocol: 'session',
    onConnect,
    oauth: {
      redirectUri: 'https://app.example.com',
      onAuth: vi.fn(),
      tokenStore: {} as Partial<TokenStore> as TokenStore,
    },
    fetch,
  });
}

/**
 * responds with a stream that stays open
 * @param cancel called once the client closes the stream
 * @returns response of the server
 */
function respondWithStream(cancel?: () => void): Response {
  return new Response(new ReadableStream({ cancel }), {
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

describe('cl:HttpMcpConnector / event stream', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.resetAllMocks();
  });

  it('should send no request before the stream is open', async () => {
    const { promise, resolve } = Promise.withResolvers<Response>();
    openStream.mockReturnValue(promise);
    const connector = createConnector();
    await connector.connect();

    const result = connector.callTool('test');
    // gives the client the time to send the request
    await new Promise((proceed) => setTimeout(proceed, 50));
    const receivedEarly = receive.mock.calls.flat();
    resolve(respondWithStream());
    await result;
    await connector.disconnect();

    expect(receivedEarly).not.toContain('tools/call');
    expect(receive).toHaveBeenCalledWith('tools/call');
  });

  it('should send no request before the server knows it is initialized', async () => {
    openStream.mockResolvedValue(respondWithStream());
    const { promise, resolve } = Promise.withResolvers<void>();
    receive.mockImplementation(async (method) =>
      method === 'notifications/initialized' ? promise : undefined,
    );
    const connector = createConnector();
    await connector.connect();

    const result = connector.callTool('test');
    // gives the client the time to send the request
    await new Promise((proceed) => setTimeout(proceed, 50));
    const receivedEarly = receive.mock.calls.flat();
    resolve();
    await result;
    await connector.disconnect();

    expect(receivedEarly).toEqual(['initialize', 'notifications/initialized']);
    expect(receive).toHaveBeenCalledWith('tools/call');
  });

  it('should send requests when the server does not open the stream', async () => {
    openStream.mockResolvedValue(new Response(null, { status: 405 }));
    const connector = createConnector();
    await connector.connect();

    const result = await connector.callTool('test');
    await connector.disconnect();

    expect(result).toEqual({ content: [] });
  });

  it('should send requests when the server is slow to open the stream', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { promise, resolve } = Promise.withResolvers<Response>();
    openStream.mockReturnValue(promise);
    const connector = createConnector();
    await connector.connect();

    const pending = connector.callTool('test');
    await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS);
    const result = await pending;
    resolve(respondWithStream());
    await connector.disconnect();

    expect(result).toEqual({ content: [] });
  });

  it('should hold requests sent as soon as it is connected', async () => {
    const { promise, resolve } = Promise.withResolvers<Response>();
    openStream.mockReturnValue(promise);
    const results: Array<Promise<unknown>> = [];
    const connector: HttpMcpConnector = createConnector(() => {
      results.push(connector.callTool('test'));
    });
    await connector.connect();

    // gives the client the time to send the request
    await new Promise((proceed) => setTimeout(proceed, 50));
    const receivedEarly = receive.mock.calls.flat();
    resolve(respondWithStream());
    await Promise.all(results);
    await connector.disconnect();

    expect(receivedEarly).toEqual(['initialize', 'notifications/initialized']);
    expect(receive).toHaveBeenCalledWith('tools/call');
  });

  it('should drop a waiting request when disconnecting', async () => {
    openStream.mockImplementation(async () => respondWithStream());
    const { promise, resolve } = Promise.withResolvers<void>();
    receive.mockImplementation(async (method) =>
      method === 'notifications/initialized' ? promise : undefined,
    );
    const connector = createConnector();
    await connector.connect();
    const dropped = expect(connector.callTool('old')).rejects.toThrow(
      'Disconnected',
    );

    await connector.disconnect();
    await connector.connect();
    const pending = connector.callTool('new');
    resolve();
    await pending;
    await dropped;
    await connector.disconnect();

    const calls = receive.mock.calls.flat();
    expect(calls.filter((method) => method === 'tools/call')).toHaveLength(1);
  });

  it.each([
    ['ends the stream', async () => new Response(new Blob([]).stream())],
    ['is unavailable', async () => new Response(null, { status: 503 })],
  ])('should reconnect when the server %s', async (_, respond) => {
    openStream
      .mockImplementationOnce(respond)
      .mockResolvedValue(respondWithStream());
    const connector = createConnector();
    await connector.connect();

    await vi.waitFor(() => expect(openStream).toHaveBeenCalledTimes(2));
    await connector.disconnect();

    expect(openStream).toHaveBeenCalledTimes(2);
  });

  it('should close the stream when disconnecting', async () => {
    const cancel = vi.fn();
    openStream.mockResolvedValue(respondWithStream(cancel));
    const connector = createConnector();
    await connector.connect();
    await connector.callTool('test');

    await connector.disconnect();

    expect(cancel).toHaveBeenCalledOnce();
    expect(openStream.mock.calls[0]?.[0]?.aborted).toBe(true);
  });
});
