/**
 * @module spec/stateless/connector
 * @file tests for HttpMcpConnector talking to a server without a session
 */

import { AuthorizationRequiredError } from '@coremcp/client/connector';
import { describe, expect, it, vi } from 'vitest';

import { HttpMcpConnector } from '#connector';

import type { JsonRpcRequestEnvelope } from '@coremcp/protocol';

import type { HttpMcpConnectorParams } from '#connector';

const handleAuthorizationChallenge = vi.hoisted(() => vi.fn());

vi.mock('#oauth/authorization-flow', () => ({ handleAuthorizationChallenge }));

const URL = 'https://api.example.com/mcp';

const discovery = {
  resultType: 'complete',
  supportedVersions: ['2026-07-28'],
  capabilities: { tools: {} },
};

const queryTool = {
  name: 'query',
  inputSchema: {
    type: 'object',
    properties: { region: { 'type': 'string', 'x-mcp-header': 'Region' } },
  },
};

/** request as it arrived at the server */
interface ReceivedRequest {
  body: JsonRpcRequestEnvelope;
  headers: Headers;
  signal: AbortSignal;
}

type Responder = (request: ReceivedRequest) => Promise<Response> | Response;

/**
 * creates a json response carrying the result of a request
 * @param request request being answered
 * @param request.body json-rpc message of the request
 * @param result result to return
 * @returns successful response
 */
const respond = (
  { body }: ReceivedRequest,
  result: Record<string, unknown>,
): Response => Response.json({ jsonrpc: '2.0', id: body.id, result });

/**
 * creates an event stream out of messages
 * @param messages messages in the order they arrive
 * @returns successful response
 */
const stream = (...messages: object[]): Response =>
  new Response(
    messages
      .map((message) => `event: message\r\ndata: ${JSON.stringify(message)}`)
      .map((event) => `${event}\r\n\r\n`)
      .join(''),
    { headers: { 'Content-Type': 'text/event-stream' } },
  );

/**
 * creates a connector and the server it talks to
 * @param responders answers by method, beyond discovery
 * @param overrides parameters that differ from the default connector
 * @returns connector and everything the server received
 */
const setup = (
  responders: Record<string, Responder> = {},
  overrides: Partial<HttpMcpConnectorParams> = {},
) => {
  const received: ReceivedRequest[] = [];
  const answers = new Map<string | undefined, Responder>([
    ['server/discover', (request) => respond(request, discovery)],
    ...Object.entries(responders),
  ]);
  const fetch = vi.fn<typeof globalThis.fetch>(async (_, init) => {
    const request: ReceivedRequest = {
      body: JSON.parse(init?.body as string) as JsonRpcRequestEnvelope,
      headers: new Headers(init?.headers),
      signal: init!.signal!,
    };
    received.push(request);

    return answers.get(request.body.method)!(request);
  });
  const onAuth = vi.fn(async () => undefined);
  const connector = new HttpMcpConnector({
    name: 'test-server',
    url: URL,
    oauth: {
      onAuth,
      redirectUri: 'https://myapp.com/callback',
      clientId: 'client',
      tokenStore: {} as HttpMcpConnectorParams['oauth']['tokenStore'],
    },
    clientInfo: { name: 'test-client', version: '1.0.0' },
    capabilities: {},
    fetch,
    ...overrides,
  });

  return { connector, fetch, onAuth, received };
};

/**
 * lists the methods that reached the server
 * @param received requests at the server
 * @returns methods in the order they arrived
 */
const listMethods = (received: ReceivedRequest[]) =>
  received.map(({ body }) => body.method);

describe('cl:HttpMcpConnector (without a session)', () => {
  describe('mt:connect', () => {
    it('should connect with a single request', async () => {
      const { connector, received, fetch } = setup();

      const { protocolVersion } = await connector.connect();
      await connector.disconnect();

      expect(protocolVersion).toBe('2026-07-28');
      expect(listMethods(received)).toEqual(['server/discover']);
      expect(fetch).toHaveBeenCalledOnce(); // neither GET nor DELETE
    });

    it.each([
      ['an empty 400', () => new Response(null, { status: 400 })],
      ['a 404 page', () => new Response('<html>', { status: 404 })],
      [
        'an unrelated error',
        () =>
          Response.json(
            { jsonrpc: '2.0', id: null, error: { code: -32_000, message: '' } },
            { status: 400 },
          ),
      ],
    ])('should open a session after %s', async (_, refuse) => {
      const { connector } = setup(
        {
          'server/discover': refuse,
          'initialize': (request) =>
            respond(request, {
              protocolVersion: '2025-11-25',
              capabilities: {},
              serverInfo: { name: 'older', version: '1.0.0' },
            }),
          'notifications/initialized': () =>
            new Response(null, { status: 202 }),
        },
        { onNotification: undefined },
      );

      const { protocolVersion } = await connector.connect();

      expect(protocolVersion).toBe('2025-11-25');
    });

    it('should not open a session when the server only knows newer versions', async () => {
      const { connector, received } = setup({
        'server/discover': ({ body }) =>
          Response.json(
            {
              jsonrpc: '2.0',
              id: body.id,
              error: {
                code: -32_022,
                message: 'Unsupported protocol version',
                data: { supported: ['2027-01-01'] },
              },
            },
            { status: 400 },
          ),
      });

      await expect(connector.connect()).rejects.toThrow(
        'Unsupported protocol version',
      );
      expect(listMethods(received)).toEqual(['server/discover']);
    });

    it('should ask the user to authorize once and then give up', async () => {
      handleAuthorizationChallenge.mockResolvedValue({
        issuer: 'https://auth.example.com',
        authorizationUrl: 'https://auth.example.com/authorize',
        codeVerifier: 'verifier',
        authServerMetadata: {},
        resourceMetadata: {},
      });
      const { connector, onAuth, received } = setup({
        'server/discover': () =>
          new Response(null, {
            status: 401,
            headers: { 'WWW-Authenticate': 'Bearer' },
          }),
      });

      await expect(connector.connect()).rejects.toThrow(
        AuthorizationRequiredError,
      );

      expect(onAuth).toHaveBeenCalledExactlyOnceWith(
        'https://auth.example.com/authorize',
      );
      expect(listMethods(received)).toEqual(['server/discover']);
    });

    it('should ask only once while several requests want authorization', async () => {
      const authorization = Promise.withResolvers<undefined>();
      handleAuthorizationChallenge.mockResolvedValue({ authorizationUrl: URL });
      const { connector, onAuth } = setup({
        'tools/list': () => new Response(null, { status: 401 }), // a challenge without details
      });
      onAuth.mockReturnValue(authorization.promise);
      await connector.connect();

      const requests = Promise.allSettled([
        connector.listTools(),
        connector.listTools(),
      ]);
      await vi.waitFor(() => {
        expect(onAuth).toHaveBeenCalled();
      });
      authorization.resolve(undefined);

      expect(await requests).toEqual([
        { status: 'rejected', reason: expect.any(AuthorizationRequiredError) },
        { status: 'rejected', reason: expect.any(AuthorizationRequiredError) },
      ]);
      expect(onAuth).toHaveBeenCalledOnce();
    });
  });

  describe('mt:submitAuthResponse', () => {
    it.each<[string, Partial<HttpMcpConnectorParams>, string[]]>([
      ['without a session', {}, ['POST']],
      ['with a session', { protocol: 'session' }, ['POST', 'GET', 'DELETE']],
    ])(
      'should send the token along with every request %s',
      async (_, overrides, methods) => {
        handleAuthorizationChallenge.mockResolvedValue({
          authorizationUrl: 'https://auth.example.com/authorize',
          state: 'state',
          codeVerifier: 'verifier',
          issuer: 'https://auth.example.com',
          scopes: [],
          authServerMetadata: {
            issuer: 'https://auth.example.com',
            token_endpoint: 'https://auth.example.com/token',
          },
          resourceMetadata: { resource: URL },
        });
        vi.stubGlobal('fetch', async () =>
          Response.json({ access_token: 'token' }),
        );
        const accepted = new Set<string>();
        const fetch = vi.fn<typeof globalThis.fetch>(async (__, init) => {
          const headers = new Headers(init?.headers);

          if (headers.get('Authorization') !== 'Bearer token') {
            return new Response(null, {
              status: 401,
              headers: { 'WWW-Authenticate': 'Bearer' },
            });
          }

          accepted.add(init!.method!);

          if (init?.method !== 'POST') {
            return new Response(null, { status: 405 });
          }

          const { id, method } = JSON.parse(
            init.body as string,
          ) as JsonRpcRequestEnvelope;
          const result =
            method === 'server/discover'
              ? discovery
              : {
                  protocolVersion: '2025-11-25',
                  capabilities: {},
                  serverInfo: { name: 'server', version: '1.0.0' },
                };

          return Response.json(
            { jsonrpc: '2.0', id, result },
            { headers: { 'Mcp-Session-Id': 'session' } },
          );
        });
        const { connector, onAuth } = setup({}, { ...overrides, fetch });
        await expect(connector.connect()).rejects.toThrow(
          AuthorizationRequiredError,
        );

        await connector.submitAuthResponse(
          'https://myapp.com/callback?code=code&state=state',
        );
        await connector.connect();
        await vi.waitFor(() => {
          expect(accepted).toContain(methods.at(1) ?? 'POST');
        });
        await connector.disconnect();

        expect([...accepted]).toEqual(methods);
        expect(onAuth).toHaveBeenCalledOnce();
      },
    );
  });

  describe('replaced tokens', () => {
    it('should repeat a request whose token was replaced on the way', async () => {
      const challenge = {
        authorizationUrl: 'https://auth.example.com/authorize',
        codeVerifier: 'verifier',
        issuer: 'https://auth.example.com',
        scopes: [],
        authServerMetadata: {
          issuer: 'https://auth.example.com',
          token_endpoint: 'https://auth.example.com/token',
        },
        resourceMetadata: { resource: URL },
      };
      handleAuthorizationChallenge
        .mockResolvedValueOnce({ ...challenge, state: 'first' })
        .mockResolvedValueOnce({ ...challenge, state: 'second' });
      const tokens = ['old', 'new'];
      vi.stubGlobal('fetch', async () =>
        Response.json({ access_token: tokens.shift() }),
      );
      const refuse = () =>
        new Response(null, {
          status: 401,
          headers: { 'WWW-Authenticate': 'Bearer' },
        });
      const submit = async (state: string) =>
        connector.submitAuthResponse(
          `https://myapp.com/callback?code=code&state=${state}`,
        );
      const { connector, onAuth, received } = setup({
        'resources/list': refuse,
        'tools/list': async (request) => {
          if (request.headers.get('Authorization') === 'Bearer new') {
            return respond(request, { tools: [] });
          }

          await submit('second');

          return refuse();
        },
      });
      await connector.connect();
      await expect(connector.listResources()).rejects.toThrow();
      await submit('first');
      await expect(connector.listResources()).rejects.toThrow();

      await expect(connector.listTools()).resolves.toEqual([]);

      expect(listMethods(received).slice(-2)).toEqual([
        'tools/list',
        'tools/list',
      ]);
      expect(onAuth).toHaveBeenCalledTimes(2);
    });
  });

  describe('change notifications', () => {
    it('should listen once the user has authorized', async () => {
      handleAuthorizationChallenge.mockResolvedValue({
        authorizationUrl: 'https://auth.example.com/authorize',
        state: 'state',
        codeVerifier: 'verifier',
        issuer: 'https://auth.example.com',
        scopes: [],
        authServerMetadata: {
          issuer: 'https://auth.example.com',
          token_endpoint: 'https://auth.example.com/token',
        },
        resourceMetadata: { resource: URL },
      });
      vi.stubGlobal('fetch', async () =>
        Response.json({ access_token: 'token' }),
      );
      const log = vi.fn();
      const { connector, onAuth, received } = setup(
        {
          'server/discover': (request) =>
            respond(request, {
              ...discovery,
              capabilities: { tools: { listChanged: true } },
            }),
          'subscriptions/listen': ({ headers }) =>
            headers.has('Authorization')
              ? new Response(new ReadableStream(), {
                  headers: { 'Content-Type': 'text/event-stream' },
                })
              : new Response(null, {
                  status: 401,
                  headers: { 'WWW-Authenticate': 'Bearer' },
                }),
        },
        { onNotification: vi.fn(), log },
      );
      await connector.connect();
      await vi.waitFor(() => expect(onAuth).toHaveBeenCalledOnce());

      await connector.submitAuthResponse(
        'https://myapp.com/callback?code=code&state=state',
      );

      await vi.waitFor(() => {
        expect(listMethods(received)).toEqual([
          'server/discover',
          'subscriptions/listen',
          'subscriptions/listen',
        ]);
      });
      expect(onAuth).toHaveBeenCalledOnce();
      expect(log).not.toHaveBeenCalledWith(
        'warn',
        expect.anything(),
        expect.anything(),
      );
    });
  });

  describe('request headers', () => {
    it('should repeat version, method and name of a request', async () => {
      const { connector, received } = setup(
        { 'tools/call': (request) => respond(request, { content: [] }) },
        {
          headers: {
            'x-tenant': 'acme',
            'mcp-method': 'spoofed',
            'x-skipped': undefined,
          },
        },
      );
      await connector.connect();

      await connector.callTool('größe');

      const headers = Object.fromEntries(received[1]!.headers);
      expect(headers).toEqual({
        'accept': 'application/json, text/event-stream',
        'content-type': 'application/json',
        'mcp-method': 'tools/call',
        'mcp-name': '=?base64?Z3LDtsOfZQ==?=',
        'mcp-protocol-version': '2026-07-28',
        'x-tenant': 'acme',
      });
    });

    it('should repeat the parameters a tool wants in headers', async () => {
      const { connector, received } = setup({
        'tools/list': (request) => respond(request, { tools: [queryTool] }),
        'tools/call': (request) => respond(request, { content: [] }),
      });
      await connector.connect();
      await connector.listTools();

      await connector.callTool('query', { region: 'eu-west' });
      await connector.callTool('query', {});

      expect(received[2]!.headers.get('Mcp-Param-Region')).toBe('eu-west');
      expect(received[3]!.headers.has('Mcp-Param-Region')).toBe(false);
    });

    it.each([
      ['json', respond],
      [
        'a stream',
        ({ body }: ReceivedRequest, result: Record<string, unknown>) =>
          stream({ jsonrpc: '2.0', id: body.id, result }),
      ],
    ])('should reject a malformed list of tools in %s', async (_, answer) => {
      const { connector } = setup({
        'tools/list': (request) => answer(request, { tools: null }),
      });
      await connector.connect();

      await expect(connector.listTools()).rejects.toThrow(TypeError);
    });

    it('should learn the headers of a tool when the server misses them', async () => {
      const { connector, received } = setup({
        'tools/list': (request) => respond(request, { tools: [queryTool] }),
        'tools/call': (request) =>
          request.headers.has('Mcp-Param-Region')
            ? respond(request, { content: [] })
            : Response.json(
                {
                  jsonrpc: '2.0',
                  id: request.body.id,
                  error: { code: -32_020, message: 'Header mismatch' },
                },
                { status: 400 },
              ),
      });
      await connector.connect();

      const result = await connector.callTool('query', { region: 'eu' });

      expect(result).toEqual({ content: [] });
      expect(listMethods(received)).toEqual([
        'server/discover',
        'tools/call',
        'tools/list',
        'tools/call',
      ]);
    });

    it('should leave out tools whose headers can not be built', async () => {
      const log = vi.fn();
      const { connector } = setup(
        {
          'tools/list': (request) =>
            respond(request, {
              tools: [
                queryTool,
                {
                  name: 'broken',
                  inputSchema: {
                    type: 'object',
                    properties: {
                      region: { 'type': 'string', 'x-mcp-header': 'bad name' },
                    },
                  },
                },
              ],
            }),
        },
        { log },
      );
      await connector.connect();

      const tools = await connector.listTools();

      expect(tools).toEqual([queryTool]);
      expect(log).toHaveBeenCalledWith('warn', 'Ignoring tool broken', {
        reason: expect.any(String),
      });
    });
  });

  describe('responses', () => {
    it('should read notifications and the result from a stream', async () => {
      const onNotification = vi.fn().mockResolvedValue(undefined);
      const progress = {
        method: 'notifications/progress',
        params: { progressToken: 1, progress: 1 },
      };
      const { connector } = setup(
        {
          'tools/call': ({ body }) =>
            stream(
              { jsonrpc: '2.0', ...progress },
              { jsonrpc: '2.0', id: body.id, result: { content: [] } },
            ),
        },
        { onNotification },
      );
      await connector.connect();

      const result = await connector.callTool('query');

      expect(result).toEqual({ content: [] });
      expect(onNotification).toHaveBeenCalledExactlyOnceWith(progress);
    });

    it.each([
      ['a stream that ends early', () => stream()],
      ['no content', () => new Response(null, { status: 202 })],
    ])('should fail on %s', async (_, answer) => {
      const { connector } = setup({ 'tools/call': answer });
      await connector.connect();

      await expect(connector.callTool('query')).rejects.toThrow(
        'Server ended tools/call without a response',
      );
    });

    it('should name the status when the server gives no reason', async () => {
      const { connector } = setup({
        'tools/call': () =>
          new Response('down', { status: 503, statusText: 'Unavailable' }),
      });
      await connector.connect();

      await expect(connector.callTool('query')).rejects.toThrow(
        'HTTP 503 Unavailable: "down"',
      );
    });
  });

  describe('giving up', () => {
    /**
     * answers a request only by failing once the client hangs up
     * @param request request that stays open
     * @param request.signal aborts when the client hangs up
     * @returns promise that never resolves
     */
    const hang: Responder = async ({ signal }) =>
      new Promise((_, reject) => {
        signal.addEventListener('abort', () => {
          reject(signal.reason as Error);
        });
      });

    it('should close the connection of a cancelled request', async () => {
      const { connector, received } = setup({ 'tools/call': hang });
      await connector.connect();
      const call = connector.callTool('query');
      await vi.waitFor(() => {
        expect(received).toHaveLength(2);
      });

      await connector.sendNotification('notifications/cancelled', {
        requestId: received[1]!.body.id,
      });

      await expect(call).rejects.toThrow('aborted');
      expect(received).toHaveLength(2);
    });

    it('should close every connection when disconnecting', async () => {
      const { connector, received } = setup({ 'tools/call': hang });
      await connector.connect();
      const call = expect(connector.callTool('query')).rejects.toThrow();
      await vi.waitFor(() => {
        expect(received).toHaveLength(2);
      });

      await connector.disconnect();

      await call;
      expect(received[1]!.signal.aborted).toBe(true);
    });
  });
});
