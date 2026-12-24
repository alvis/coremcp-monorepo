/**
 * @module oauth/proxy/handlers/revoke
 * @description Revocation handler for the OAuth proxy.
 * Forwards revocation to external AS and cleans up local token mappings.
 */

import { HTTP_UNAUTHORIZED, HTTP_OK } from '#constants/http';

import { createBasicAuthHeader, forwardFormRequest } from '../forwarder';
import {
  extractClientCredentials,
  hashToken,
  sendErrorResponse,
} from '../proxy-crypto';
import { validateClientCredentials } from '../registration';

import type { FastifyReply, FastifyRequest } from 'fastify';

import type { ProxyHandlerContext } from '../config';
import type { ProxyRevocationRequestWire } from '../types';

// REVOCATION HANDLER //

/**
 * proxies revocation request to external AS and cleans up local token mappings.
 * @param request fastify request with revocation body
 * @param reply fastify reply object
 * @param context proxy configuration and storage the handler works with
 * @param context.config OAuth proxy configuration
 * @param context.storage proxy storage adapter
 */
export async function handleRevoke(
  // eslint-disable-next-line @typescript-eslint/naming-convention -- OAuth wire format uses snake_case parameters per RFC 7009
  request: FastifyRequest<{ Body: ProxyRevocationRequestWire }>,
  reply: FastifyReply,
  { config, storage }: ProxyHandlerContext,
): Promise<void> {
  const { token, token_type_hint: tokenTypeHint } = request.body;

  // extract and validate client credentials
  const credentials = extractClientCredentials(request);

  if (!credentials) {
    sendErrorResponse(reply, HTTP_UNAUTHORIZED, {
      error: 'invalid_client',
      description: 'Client authentication required',
    });

    return;
  }

  // validate client credentials
  const client = await validateClientCredentials(
    credentials.clientId,
    credentials.clientSecret,
    storage,
  );

  if (!client) {
    sendErrorResponse(reply, HTTP_UNAUTHORIZED, {
      error: 'invalid_client',
      description: 'Invalid client credentials',
    });

    return;
  }

  // forward to external AS
  const revocationEndpoint =
    config.externalAS.revocationEndpoint ??
    `${config.externalAS.issuer}/oauth/revoke`;

  const authHeader = createBasicAuthHeader(
    config.proxyClient.clientId,
    config.proxyClient.clientSecret,
  );

  // forward revocation request (we don't care about the result per RFC 7009)
  await forwardFormRequest(
    revocationEndpoint,
    { Authorization: authHeader },
    {
      token,
      token_type_hint: tokenTypeHint,
    },
  );

  // delete local token mapping if it exists
  const tokenHash = hashToken(token);

  await storage.destroyTokenMapping(tokenHash);

  // RFC 7009: always return 200 OK for revocation
  void reply.status(HTTP_OK).send();
}
