/**
 * @module oauth/proxy/handlers/callback
 * @description callback handler for the OAuth proxy.
 * Receives authorization code from external AS and redirects to original client.
 */

import { HTTP_BAD_REQUEST } from '#constants/http';

import { sendErrorRedirect, sendErrorResponse } from '../proxy-crypto';
import { decodeProxyState, ProxyStateError } from '../state';

import type { FastifyReply, FastifyRequest } from 'fastify';

import type { AuthCodeMapping, ProxyStorageAdapter } from '../adapter';
import type { ProxyHandlerContext } from '../config';
import type { ProxyState } from '../state';

// CONSTANTS //

/** Authorization code expiry: 10 minutes in milliseconds */
const AUTH_CODE_EXPIRY_MS = 600_000;

// TYPES //

/** Query parameters for callback request (OAuth wire format) */
/* eslint-disable @typescript-eslint/naming-convention -- OAuth wire format uses snake_case parameters per RFC 6749 */
interface CallbackQueryWire {
  /** Authorization code from external AS */
  code?: string;
  /** Encoded proxy state */
  state?: string;
  /** OAuth error code (if authorization failed) */
  error?: string;
  /** OAuth error description */
  error_description?: string;
  /** OAuth error URI */
  error_uri?: string;
}
/* eslint-enable @typescript-eslint/naming-convention */

// HELPER FUNCTIONS //

/**
 * stores the auth code mapping and redirects to original client.
 * @param reply fastify reply object
 * @param storage proxy storage adapter
 * @param grant authorization granted by the external AS
 * @param grant.code authorization code from external AS
 * @param grant.proxyState decoded proxy state containing original client info
 */
async function storeAndRedirect(
  reply: FastifyReply,
  storage: ProxyStorageAdapter,
  { code, proxyState }: { code: string; proxyState: ProxyState },
): Promise<void> {
  const now = Date.now();
  const authCodeMapping: AuthCodeMapping = {
    clientId: proxyState.clientId,
    redirectUri: proxyState.redirectUri,
    codeChallenge: proxyState.codeChallenge,
    codeChallengeMethod: proxyState.codeChallengeMethod,
    scope: proxyState.scope,
    issuedAt: now,
    expiresAt: now + AUTH_CODE_EXPIRY_MS,
  };

  await storage.upsertAuthCodeMapping(code, authCodeMapping);

  // redirect to original client with authorization code
  const clientUrl = new URL(proxyState.redirectUri);
  clientUrl.searchParams.set('code', code);

  if (proxyState.originalState) {
    clientUrl.searchParams.set('state', proxyState.originalState);
  }

  void reply.redirect(clientUrl.href);
}

// CALLBACK HANDLER //

/**
 * handles GET /oauth/callback - receives auth code from external AS.
 * @param request fastify request with callback query parameters
 * @param reply fastify reply object
 * @param context proxy configuration and storage the handler works with
 * @param context.config OAuth proxy configuration
 * @param context.storage proxy storage adapter
 */
export async function handleCallback(
  // eslint-disable-next-line @typescript-eslint/naming-convention -- OAuth wire format uses snake_case parameters per RFC 6749
  request: FastifyRequest<{ Querystring: CallbackQueryWire }>,
  reply: FastifyReply,
  { config, storage }: ProxyHandlerContext,
): Promise<void> {
  const query = request.query;
  const stateParam = query.state;

  // validate state is present
  if (!stateParam) {
    sendErrorResponse(reply, HTTP_BAD_REQUEST, {
      error: 'invalid_request',
      description: 'Missing state parameter',
    });

    return;
  }

  // decode and verify proxy state
  let proxyState: ProxyState;

  try {
    proxyState = await decodeProxyState(stateParam, config.stateSecret);
  } catch (stateError) {
    if (stateError instanceof ProxyStateError) {
      sendErrorResponse(reply, HTTP_BAD_REQUEST, {
        error: 'invalid_request',
        description: `Invalid state: ${stateError.message}`,
      });

      return;
    }

    throw stateError;
  }

  // if external AS returned an error, forward it to the original client
  if (query.error) {
    sendErrorRedirect(reply, proxyState.redirectUri, {
      error: query.error,
      description: query.error_description ?? 'Authorization failed',
      state: proxyState.originalState,
    });

    return;
  }

  // validate authorization code is present
  if (!query.code) {
    sendErrorRedirect(reply, proxyState.redirectUri, {
      error: 'server_error',
      description: 'Missing authorization code from authorization server',
      state: proxyState.originalState,
    });

    return;
  }

  // store auth code mapping and redirect to original client
  await storeAndRedirect(reply, storage, { code: query.code, proxyState });
}
