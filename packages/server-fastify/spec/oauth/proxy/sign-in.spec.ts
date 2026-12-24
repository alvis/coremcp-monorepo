/**
 * @module spec/oauth/proxy/sign-in
 * @file tests for signing in through the proxy, the way a client sees it
 */

import { McpServer } from '@coremcp/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { HTTPTransport } from '#http';

import type { HTTPTransportOptions } from '#http';

const PORT = 8097;
const SERVER = `http://127.0.0.1:${PORT}`;
const ISSUER = 'https://mcp.example.com'; // where clients reach the server
const EXTERNAL_ISSUER = 'https://auth.example.com';
const REDIRECT_URI = 'http://localhost:3000/callback';

const log = vi.fn();

const options: HTTPTransportOptions = {
  host: '127.0.0.1',
  port: PORT,
  baseUrl: `${ISSUER}/`,
  log,
  mcpServer: new McpServer({
    serverInfo: { name: 'server', version: '1.0.0' },
  }),
  auth: {
    mode: 'proxy',
    config: {
      issuer: EXTERNAL_ISSUER,
      proxyCredentials: {
        clientId: 'proxy-client',
        clientSecret: 'proxy-secret',
        redirectUri: `${ISSUER}/oauth/callback`,
        allowedScopes: ['mcp'],
      },
      stateJwt: { secret: 'a-very-long-secret-key-at-least-32-chars' },
    },
  },
};

const transport = new HTTPTransport(options);

/**
 * reads a json document of the server
 * @param path path of the document
 * @returns parsed document
 */
const read = async (path: string): Promise<unknown> =>
  (await fetch(`${SERVER}${path}`)).json();

/**
 * registers a client
 * @returns answer to the registration
 */
const registerClient = async () => {
  const response = await fetch(`${SERVER}/oauth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      redirect_uris: [REDIRECT_URI],
      application_type: 'native',
    }),
  });

  return (await response.json()) as Record<string, string>;
};

/**
 * follows a redirect of the server
 * @param path path of the endpoint
 * @param query parameters of the request
 * @returns where the server sends the user
 */
const redirect = async (
  path: string,
  query: Record<string, string>,
): Promise<URL> => {
  const { headers } = await fetch(
    `${SERVER}${path}?${new URLSearchParams(query).toString()}`,
    { redirect: 'manual' },
  );

  return new URL(headers.get('Location')!);
};

describe('OAuth proxy', () => {
  beforeAll(async () => transport.start());

  afterAll(async () => transport.stop());

  it('should warn when it does not know its public address', async () => {
    const port = PORT + 1000;
    const local = new HTTPTransport({ ...options, port, baseUrl: undefined });

    await local.start();
    await local.stop();

    expect(log).toHaveBeenCalledWith(
      'warn',
      expect.stringContaining('baseUrl'),
      { issuer: `http://127.0.0.1:${port}` },
    );
  });

  it('should lead a client without a token to the authorization server', async () => {
    const response = await fetch(`${SERVER}/mcp?a=b`, { method: 'POST' });
    const resourceMetadata = await read(
      '/.well-known/oauth-protected-resource/mcp',
    );
    const issuerMetadata = await read(
      '/.well-known/oauth-authorization-server',
    );

    expect(response.status).toBe(401);
    expect(response.headers.get('WWW-Authenticate')).toBe(
      `Bearer realm="MCP Server", scope="mcp", resource_metadata="${ISSUER}/.well-known/oauth-protected-resource/mcp"`,
    );
    expect(resourceMetadata).toEqual({
      resource: `${ISSUER}/mcp`,
      authorization_servers: [ISSUER],
      bearer_methods_supported: ['header'],
      scopes_supported: ['mcp'],
    });
    expect(issuerMetadata).toMatchObject({
      issuer: ISSUER,
      authorization_response_iss_parameter_supported: true,
    });
  });

  it('should explain what is wrong with a token', async () => {
    const { headers } = await fetch(`${SERVER}/mcp`, {
      method: 'POST',
      headers: { Authorization: 'Bearer unknown' },
    });

    expect(headers.get('WWW-Authenticate')).toMatch(
      /^Bearer realm="MCP Server", error="invalid_token", scope="mcp"/,
    );
  });

  it('should register the application type', async () => {
    expect(await registerClient()).toMatchObject({
      application_type: 'native',
    });
  });

  it('should name its issuer in every authorization response', async () => {
    const { client_id } = await registerClient();
    const request = { client_id: client_id!, redirect_uri: REDIRECT_URI };

    const refusal = await redirect('/oauth/authorize', {
      ...request,
      scope: 'unknown',
    });
    const question = await redirect('/oauth/authorize', {
      ...request,
      scope: 'mcp',
    });
    const answer = await redirect('/oauth/callback', {
      code: 'code',
      state: question.searchParams.get('state')!,
      iss: EXTERNAL_ISSUER,
    });

    expect(Object.fromEntries(refusal.searchParams)).toMatchObject({
      error: 'invalid_scope',
      iss: ISSUER,
    });
    expect(question.origin).toBe(EXTERNAL_ISSUER);
    expect(Object.fromEntries(answer.searchParams)).toEqual({
      code: 'code',
      iss: ISSUER,
    });
  });
});
