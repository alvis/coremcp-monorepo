/**
 * @module oauth/proxy/handlers/token
 * @description Token handler for the OAuth proxy.
 * Validates local client, verifies PKCE, and forwards token request to external AS.
 */

import { HTTP_BAD_REQUEST, HTTP_UNAUTHORIZED } from '#constants/http';
import { MS_PER_SECOND } from '#constants/time';

import {
  createBasicAuthHeader,
  forwardFormRequest,
  ForwarderError,
} from '../forwarder';
import {
  extractClientCredentials,
  hashToken,
  sendErrorResponse,
  validateCodeMapping,
  validateCodeVerifier,
} from '../proxy-crypto';
import { validateClientCredentials } from '../registration';

import type { FastifyReply, FastifyRequest } from 'fastify';

import type { ProxyStorageAdapter } from '../adapter';
import type { OAuthProxyConfig, ProxyHandlerContext } from '../config';
import type { ForwardResult } from '../forwarder';
import type { ClientCredentials } from '../proxy-crypto';
import type { ProxyTokenRequestWire, ProxyTokenResponseWire } from '../types';

/** everything a grant handler needs once the client is authenticated */
interface GrantContext extends ProxyHandlerContext {
  /** fastify reply the grant is answered on */
  reply: FastifyReply;
  /** validated client credentials */
  credentials: ClientCredentials;
}

/**
 * stores access and refresh token mappings after successful token exchange.
 * @param storage proxy storage adapter
 * @param tokenResponse token response from external AS
 * @param clientId client identifier for mapping
 */
async function storeTokenMappings(
  storage: ProxyStorageAdapter,
  tokenResponse: ProxyTokenResponseWire,
  clientId: string,
): Promise<void> {
  const now = Date.now();
  await storage.upsertTokenMapping(hashToken(tokenResponse.access_token), {
    clientId,
    tokenType: 'access_token',
    issuedAt: now,
    expiresAt: now + tokenResponse.expires_in * MS_PER_SECOND,
  });
  if (tokenResponse.refresh_token) {
    await storage.upsertTokenMapping(hashToken(tokenResponse.refresh_token), {
      clientId,
      tokenType: 'refresh_token',
      issuedAt: now,
    });
  }
}

/**
 * forwards token request to external AS.
 * @param config OAuth proxy configuration
 * @param params form parameters to forward
 * @returns forward result with token response
 */
async function forwardTokenRequest(
  config: OAuthProxyConfig,
  params: Record<string, string | undefined>,
): Promise<ForwardResult<ProxyTokenResponseWire>> {
  const tokenEndpoint =
    config.externalAS.tokenEndpoint ??
    `${config.externalAS.issuer}/oauth/token`;
  const authHeader = createBasicAuthHeader(
    config.proxyClient.clientId,
    config.proxyClient.clientSecret,
  );

  return forwardFormRequest<ProxyTokenResponseWire>(
    tokenEndpoint,
    { Authorization: authHeader },
    params,
  );
}

/**
 * processes forward result and stores token mappings if successful.
 * @param result forward result from external AS
 * @param context grant being answered
 * @param context.reply fastify reply object
 * @param context.storage proxy storage adapter
 * @param context.credentials client the tokens are mapped to
 */
async function handleForwardResult(
  result: ForwardResult<ProxyTokenResponseWire>,
  { reply, storage, credentials }: GrantContext,
): Promise<void> {
  if (!result.success || !result.data) {
    const error =
      result.error ??
      new ForwarderError({
        message: 'token exchange failed',
        statusCode: HTTP_BAD_REQUEST,
        errorCode: 'server_error',
        errorDescription: 'token exchange failed',
      });
    void reply.status(result.statusCode).send(error.toWireFormat());

    return;
  }
  await storeTokenMappings(storage, result.data, credentials.clientId);
  void reply.status(result.statusCode).send(result.data);
}

/**
 * exchanges authorization code for tokens via external AS.
 * @param body token request body
 * @param context authenticated grant context
 */
async function handleAuthorizationCodeGrant(
  body: ProxyTokenRequestWire,
  context: GrantContext,
): Promise<void> {
  const { reply, config, storage, credentials } = context;
  const { code, redirect_uri: redirectUri, code_verifier: codeVerifier } = body;
  if (!code) {
    sendErrorResponse(reply, HTTP_BAD_REQUEST, {
      error: 'invalid_request',
      description: 'code is required',
    });

    return;
  }

  const codeMapping = await storage.consumeAuthCodeMapping(code);
  if (!codeMapping) {
    sendErrorResponse(reply, HTTP_BAD_REQUEST, {
      error: 'invalid_grant',
      description: 'invalid or expired authorization code',
    });

    return;
  }

  const claim = { clientId: credentials.clientId, redirectUri };
  if (
    !validateCodeMapping(codeMapping, claim, reply) ||
    !validateCodeVerifier(codeMapping, codeVerifier, reply)
  ) {
    return;
  }

  const result = await forwardTokenRequest(config, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: config.proxyClient.redirectUri,
    code_verifier: codeVerifier,
  });

  await handleForwardResult(result, context);
}

/**
 * exchanges refresh token for new tokens via external AS.
 * @param body token request body
 * @param context authenticated grant context
 */
async function handleRefreshTokenGrant(
  body: ProxyTokenRequestWire,
  context: GrantContext,
): Promise<void> {
  const { reply, config } = context;
  const { refresh_token: refreshToken, scope } = body;
  if (!refreshToken) {
    sendErrorResponse(reply, HTTP_BAD_REQUEST, {
      error: 'invalid_request',
      description: 'refresh_token is required',
    });

    return;
  }

  const result = await forwardTokenRequest(config, {
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    scope,
  });

  await handleForwardResult(result, context);
}

/**
 * validates client credentials and returns them if valid.
 * @param request fastify request with token body
 * @param reply fastify reply object
 * @param storage proxy storage adapter
 * @returns validated credentials or null if invalid
 */
async function validateAndExtractCredentials(
  // eslint-disable-next-line @typescript-eslint/naming-convention -- OAuth wire format uses snake_case parameters per RFC 6749
  request: FastifyRequest<{ Body: ProxyTokenRequestWire }>,
  reply: FastifyReply,
  storage: ProxyStorageAdapter,
): Promise<ClientCredentials | null> {
  const credentials = extractClientCredentials(request);
  if (!credentials) {
    sendErrorResponse(reply, HTTP_UNAUTHORIZED, {
      error: 'invalid_client',
      description: 'client authentication required',
    });

    return null;
  }
  const client = await validateClientCredentials(
    credentials.clientId,
    credentials.clientSecret,
    storage,
  );
  if (!client) {
    sendErrorResponse(reply, HTTP_UNAUTHORIZED, {
      error: 'invalid_client',
      description: 'invalid client credentials',
    });

    return null;
  }

  return credentials;
}

/**
 * proxies token request to external AS, dispatching the appropriate grant handler.
 * @param request fastify request with token body
 * @param reply fastify reply object
 * @param context proxy configuration and storage the handler works with
 * @param context.config OAuth proxy configuration
 * @param context.storage proxy storage adapter
 */
export async function handleToken(
  // eslint-disable-next-line @typescript-eslint/naming-convention -- OAuth wire format uses snake_case parameters per RFC 6749
  request: FastifyRequest<{ Body: ProxyTokenRequestWire }>,
  reply: FastifyReply,
  { config, storage }: ProxyHandlerContext,
): Promise<void> {
  const credentials = await validateAndExtractCredentials(
    request,
    reply,
    storage,
  );
  if (!credentials) {
    return;
  }

  const grant = { reply, config, storage, credentials };
  const { grant_type: grantType } = request.body;
  switch (grantType) {
    case 'authorization_code':
      await handleAuthorizationCodeGrant(request.body, grant);
      break;
    case 'refresh_token':
      await handleRefreshTokenGrant(request.body, grant);
      break;
    default:
      sendErrorResponse(reply, HTTP_BAD_REQUEST, {
        error: 'unsupported_grant_type',
        description: `unsupported grant_type: ${grantType}`,
      });
  }
}
