/**
 * @module middleware/proxy-auth
 * @description creates Fastify preHandler middleware for OAuth proxy mode token validation.
 * Validates tokens issued through the proxy by checking local token mappings.
 */

import { createHash } from 'node:crypto';

import { HTTP_FORBIDDEN, HTTP_UNAUTHORIZED } from '#constants/http';
import { buildWWWAuthenticateHeader } from '#oauth/resource-server/errors';
import { extractBearerToken } from '#oauth/resource-server/validation';

import type {
  FastifyReply,
  FastifyRequest,
  preHandlerAsyncHookHandler,
} from 'fastify';

import type { ProxyStorageAdapter, TokenMapping } from '#oauth/proxy/adapter';

/** paths that should be excluded from proxy token validation */
const EXCLUDED_PATH_PREFIXES = [
  '/oauth/',
  '/.well-known/',
  '/health',
  '/management/',
];

/**
 * checks if a URL path should be excluded from token validation
 * @param url request URL to check
 * @returns true if the path should skip token validation
 */
function isExcludedPath(url: string): boolean {
  return EXCLUDED_PATH_PREFIXES.some((prefix) =>
    prefix.endsWith('/')
      ? url.startsWith(prefix)
      : url === prefix || url.startsWith(prefix + '/'),
  );
}

/** reports why a request is refused */
type Refuse = (
  statusCode: number,
  failure: { error: string; description: string },
) => void;

/**
 * prepares refusals that tell the client how to get a sufficient token
 * @param request request that may be refused
 * @param reply fastify reply object
 * @param offer what the client can ask for, and where
 * @param offer.requiredScopes scopes a sufficient token needs
 * @param offer.baseUrl address clients reach the server at
 * @returns function that sends a refusal
 */
function createRefusal(
  request: FastifyRequest,
  reply: FastifyReply,
  { requiredScopes, baseUrl }: { requiredScopes: string[]; baseUrl: string },
): Refuse {
  const [path] = request.url.split('?', 1);

  return (statusCode, { error, description }) => {
    const challenge = buildWWWAuthenticateHeader({
      // a client that sent no token has made no mistake (RFC 6750 section 3.1)
      error: request.headers.authorization ? error : undefined,
      scope: requiredScopes.join(' '),
      resourceMetadata: `${baseUrl}/.well-known/oauth-protected-resource${path}`,
    });

    void reply
      .code(statusCode)
      .header('WWW-Authenticate', challenge)
      .send({ error, error_description: description });
  };
}

/**
 * computes SHA256 hash of a token for secure storage lookup
 * @param token token string to hash
 * @returns hex-encoded SHA256 hash
 */
function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * validates token mapping exists and is not expired
 * @param storage proxy storage adapter
 * @param tokenHash hashed token to lookup
 * @param refuse reports a failed validation
 * @returns token mapping if valid, null otherwise
 */
async function validateTokenMapping(
  storage: ProxyStorageAdapter,
  tokenHash: string,
  refuse: Refuse,
): Promise<TokenMapping | null> {
  const mapping = await storage.findTokenMapping(tokenHash);
  if (!mapping) {
    refuse(HTTP_UNAUTHORIZED, {
      error: 'invalid_token',
      description: 'token not recognized',
    });

    return null;
  }
  if (mapping.expiresAt && Date.now() > mapping.expiresAt) {
    refuse(HTTP_UNAUTHORIZED, {
      error: 'invalid_token',
      description: 'token expired',
    });

    return null;
  }

  return mapping;
}

/**
 * validates client exists and has required scopes
 * @param storage proxy storage adapter
 * @param requirement client to look up and what it must be allowed to do
 * @param requirement.clientId client identifier to validate
 * @param requirement.requiredScopes scopes that must be present
 * @param refuse reports a failed validation
 * @returns true if valid, false otherwise
 */
async function validateClientScopes(
  storage: ProxyStorageAdapter,
  { clientId, requiredScopes }: { clientId: string; requiredScopes: string[] },
  refuse: Refuse,
): Promise<boolean> {
  const client = await storage.findClient(clientId);
  if (!client) {
    refuse(HTTP_UNAUTHORIZED, {
      error: 'invalid_token',
      description: 'token client not found',
    });

    return false;
  }
  if (requiredScopes.length > 0 && client.scope) {
    const clientScopes = new Set(client.scope.split(' '));
    if (requiredScopes.some((scope) => !clientScopes.has(scope))) {
      refuse(HTTP_FORBIDDEN, {
        error: 'insufficient_scope',
        description: `required scopes: ${requiredScopes.join(' ')}`,
      });

      return false;
    }
  }

  return true;
}

/**
 * creates proxy oauth token validation middleware
 * validates tokens by checking local token mappings and verifying client ownership
 * @param storage proxy storage adapter for token and client lookups
 * @param requiredScopes scopes required for access (default: ['mcp'])
 * @param baseUrl address clients reach the server at
 * @returns fastify preHandler hook that validates proxy-issued tokens
 */
export function createProxyAuthMiddleware(
  storage: ProxyStorageAdapter,
  requiredScopes: string[],
  baseUrl: string,
): preHandlerAsyncHookHandler {
  return async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    if (isExcludedPath(request.url)) {
      return;
    }

    const refuse = createRefusal(request, reply, { requiredScopes, baseUrl });
    const token = extractBearerToken(request.headers.authorization);
    if (!token) {
      refuse(HTTP_UNAUTHORIZED, {
        error: 'invalid_token',
        description: 'Bearer token required',
      });

      return;
    }

    const mapping = await validateTokenMapping(
      storage,
      hashToken(token),
      refuse,
    );
    if (!mapping) {
      return;
    }

    await validateClientScopes(
      storage,
      { clientId: mapping.clientId, requiredScopes },
      refuse,
    );
  };
}
