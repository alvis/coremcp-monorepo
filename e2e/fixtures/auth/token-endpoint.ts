/** token endpoint of the mock OAuth authorization server */

import { createHash } from 'node:crypto';

import { issueTokens, store } from './store';

/** answer of the token endpoint, either tokens or an OAuth error */
type TokenAnswer = Record<string, unknown>;

/**
 * exchanges a grant for tokens
 * @param params form fields of the token request
 * @returns tokens, or the error to report with a 400 response
 */
export function exchangeGrant(params: URLSearchParams): TokenAnswer {
  const grantType = params.get('grant_type');

  switch (grantType) {
    case 'authorization_code':
      return exchangeCode(params);
    case 'refresh_token':
      return exchangeRefreshToken(params);
    default:
      return {
        error: 'unsupported_grant_type',
        error_description: `Grant type not supported: ${grantType ?? 'none'}`,
      };
  }
}

/**
 * exchanges an authorization code for tokens
 * @param params form fields of the token request
 * @returns tokens, or the reason the code is refused
 */
function exchangeCode(params: URLSearchParams): TokenAnswer {
  const code = params.get('code') ?? '';
  const authCode = store.codes.get(code);

  if (!authCode) {
    return refuseGrant('Authorization code not found or expired');
  }

  if (authCode.clientId !== (params.get('client_id') ?? '')) {
    return refuseGrant('Client ID mismatch');
  }

  const challenge = createHash('sha256')
    .update(params.get('code_verifier') ?? '')
    .digest('base64url');

  if (challenge !== authCode.codeChallenge) {
    return refuseGrant('Invalid code_verifier');
  }

  // a code works only once
  store.codes.delete(code);

  return Date.now() > authCode.expiresAt
    ? refuseGrant('Authorization code expired')
    : issueTokens(authCode.clientId, authCode.scope);
}

/**
 * exchanges a refresh token for new tokens, after which it no longer works
 * @param params form fields of the token request
 * @returns tokens, or the reason the refresh token is refused
 */
function exchangeRefreshToken(params: URLSearchParams): TokenAnswer {
  const refreshToken = params.get('refresh_token') ?? '';
  const stored = store.refreshTokens.get(refreshToken);

  if (!stored) {
    return refuseGrant('Refresh token not found or expired');
  }

  if (stored.clientId !== (params.get('client_id') ?? '')) {
    return refuseGrant('Client ID mismatch');
  }

  store.refreshTokens.delete(refreshToken);

  return issueTokens(stored.clientId, stored.scope);
}

/**
 * creates the answer to a grant that cannot be accepted
 * @param description explanation for the developer of the client
 * @returns OAuth error
 */
function refuseGrant(description: string): TokenAnswer {
  return { error: 'invalid_grant', error_description: description };
}
