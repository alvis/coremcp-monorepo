/**
 * mock OAuth 2.0 authorization server for E2E auth tests (HTTP only)
 *
 * provides a minimal but spec-compliant OAuth 2.1 server with PKCE support,
 * dynamic client registration, token refresh, and scope challenges.
 */

import { createServer } from 'node:http';

import {
  clearStore,
  generateRandom,
  MS_PER_SECOND,
  store,
  validateAccessToken,
} from './auth/store';
import { exchangeGrant } from './auth/token-endpoint';
import { HTTP_STATUS } from './http-status';

import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export { tokenHasScope, validateAccessToken } from './auth/store';

/** time in milliseconds before an authorization code expires (5 minutes) */
const CODE_LIFETIME = 300_000;

/** number of random bytes in an authorization code */
const CODE_BYTES = 16;

/** number of random bytes in a client identifier */
const CLIENT_ID_BYTES = 8;

/** the running server, absent while there is none */
const running: { server?: Server } = {};

/** handler of one endpoint */
type EndpointHandler = (
  req: IncomingMessage,
  res: ServerResponse,
) => Promise<void> | void;

/** endpoints by their path */
const endpoints = new Map<string, EndpointHandler>([
  ['/.well-known/oauth-authorization-server', handleMetadata],
  ['/register', acceptPost(handleRegister)],
  ['/authorize', handleAuthorize],
  ['/token', acceptPost(handleToken)],
  ['/introspect', acceptPost(handleIntrospect)],
]);

/**
 * starts the mock OAuth authorization server
 * @param port port to listen on (defaults to 0 for dynamic allocation)
 * @returns promise that resolves with the actual port when the server is listening
 */
export async function startAuthServer(port = 0): Promise<number> {
  clearStore();

  const server = createServer((req, res) => {
    const { pathname } = parseUrl(req);
    const handle = endpoints.get(pathname);

    if (handle) {
      void handle(req, res);
    } else {
      res.writeHead(HTTP_STATUS.NOT_FOUND);
      res.end('Not Found');
    }
  });

  running.server = server;

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      resolve((server.address() as AddressInfo).port);
    });
  });
}

/**
 * stops the mock OAuth authorization server
 * @returns promise that resolves when the server has closed
 */
export async function stopAuthServer(): Promise<void> {
  const { server } = running;

  if (!server) {
    return;
  }

  return new Promise((resolve) => {
    server.close(() => {
      delete running.server;
      clearStore();
      resolve();
    });
  });
}

/**
 * answers with the authorization server metadata of RFC 8414
 * @param req incoming request
 * @param res server response
 */
function handleMetadata(req: IncomingMessage, res: ServerResponse): void {
  const baseUrl = `http://localhost:${req.socket.localPort}`;

  sendJson(res, HTTP_STATUS.OK, {
    issuer: baseUrl,
    authorization_endpoint: `${baseUrl}/authorize`,
    token_endpoint: `${baseUrl}/token`,
    registration_endpoint: `${baseUrl}/register`,
    introspection_endpoint: `${baseUrl}/introspect`,
    scopes_supported: ['mcp:read', 'mcp:write', 'mcp:admin', 'mcp'],
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_basic'],
  });
}

/**
 * registers a client that introduces itself
 * @param body client metadata as JSON
 * @param res server response
 */
function handleRegister(body: string, res: ServerResponse): void {
  const data = JSON.parse(body) as Partial<
    Record<'client_name', string> &
      Record<'redirect_uris' | 'grant_types' | 'response_types', string[]>
  >;

  const clientId = `client-${generateRandom(CLIENT_ID_BYTES)}`;
  const client = {
    clientId,
    clientName: data.client_name ?? 'Unknown Client',
    redirectUris: data.redirect_uris ?? [],
    grantTypes: data.grant_types ?? ['authorization_code', 'refresh_token'],
    responseTypes: data.response_types ?? ['code'],
  };

  store.clients.set(clientId, client);

  // RFC 7591 section 3.2.1: server MUST respond with HTTP 201 Created
  sendJson(res, HTTP_STATUS.CREATED, {
    client_id: clientId,
    client_name: client.clientName,
    redirect_uris: client.redirectUris,
    grant_types: client.grantTypes,
    response_types: client.responseTypes,
    token_endpoint_auth_method: 'none',
  });
}

/**
 * approves an authorization request at once and redirects back with a code
 * @param req incoming request
 * @param res server response
 */
function handleAuthorize(req: IncomingMessage, res: ServerResponse): void {
  const { searchParams } = parseUrl(req);
  const redirectUri = searchParams.get('redirect_uri') ?? '';
  const codeChallenge = searchParams.get('code_challenge') ?? '';
  const state = searchParams.get('state');

  // PKCE is required: reject if code_challenge is missing
  if (!codeChallenge) {
    sendJson(res, HTTP_STATUS.BAD_REQUEST, {
      error: 'invalid_request',
      error_description: 'code_challenge is required for PKCE',
    });

    return;
  }

  const code = generateRandom(CODE_BYTES);

  store.codes.set(code, {
    clientId: searchParams.get('client_id') ?? '',
    redirectUri,
    codeChallenge,
    codeChallengeMethod: searchParams.get('code_challenge_method') ?? 'S256',
    scope: searchParams.get('scope') ?? '',
    expiresAt: Date.now() + CODE_LIFETIME,
    resource: searchParams.get('resource') ?? undefined,
  });

  const callbackUrl = new URL(redirectUri);
  callbackUrl.searchParams.set('code', code);

  if (state) {
    callbackUrl.searchParams.set('state', state);
  }

  res.writeHead(HTTP_STATUS.FOUND, { Location: callbackUrl.href });
  res.end();
}

/**
 * answers a token request
 * @param body form fields of the request
 * @param res server response
 */
function handleToken(body: string, res: ServerResponse): void {
  const answer = exchangeGrant(new URLSearchParams(body));

  sendJson(
    res,
    'error' in answer ? HTTP_STATUS.BAD_REQUEST : HTTP_STATUS.OK,
    answer,
  );
}

/**
 * answers a token introspection request of RFC 7662
 * @param body form fields of the request
 * @param res server response
 */
function handleIntrospect(body: string, res: ServerResponse): void {
  const token = new URLSearchParams(body).get('token') ?? '';
  const stored = validateAccessToken(token);

  sendJson(
    res,
    HTTP_STATUS.OK,
    stored
      ? {
          active: true,
          sub: stored.clientId,
          scope: stored.scope,
          exp: Math.floor(stored.expiresAt / MS_PER_SECOND),
          client_id: stored.clientId,
          token_type: 'Bearer',
        }
      : { active: false },
  );
}

/**
 * makes an endpoint read the body of POST requests and refuse any other
 * @param handle receives the body of the request
 * @returns handler of the endpoint
 */
function acceptPost(
  handle: (body: string, res: ServerResponse) => void,
): EndpointHandler {
  return async (req, res) => {
    if (req.method !== 'POST') {
      res.writeHead(HTTP_STATUS.METHOD_NOT_ALLOWED);
      res.end();

      return;
    }

    const chunks: Buffer[] = [];

    for await (const chunk of req) {
      chunks.push(chunk as Buffer);
    }

    handle(Buffer.concat(chunks).toString('utf8'), res);
  };
}

/**
 * parses the URL of a request, of which only the path and query matter
 * @param req incoming request
 * @returns parsed URL
 */
function parseUrl(req: IncomingMessage): URL {
  return new URL(req.url ?? '/', 'http://localhost');
}

/**
 * sends a JSON response
 * @param res server response object
 * @param statusCode HTTP status code
 * @param data response body data
 */
function sendJson(
  res: ServerResponse,
  statusCode: number,
  data: Record<string, unknown>,
): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}
