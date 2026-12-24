/** what the mock OAuth authorization server has handed out */

import { randomBytes } from 'node:crypto';

/** access token expiration time in seconds */
export const TOKEN_EXPIRY_SECONDS = 3600;

/** milliseconds per second */
export const MS_PER_SECOND = 1000;

/** number of random bytes in an access or refresh token */
const TOKEN_BYTES = 32;

/** registered OAuth client entry */
interface RegisteredClient {
  /** unique client identifier */
  clientId: string;
  /** human-readable client name */
  clientName: string;
  /** allowed redirect URIs */
  redirectUris: string[];
  /** allowed grant types */
  grantTypes: string[];
  /** allowed response types */
  responseTypes: string[];
}

/** authorization code entry */
interface AuthorizationCode {
  /** client that requested the code */
  clientId: string;
  /** redirect URI used in the request */
  redirectUri: string;
  /** PKCE code challenge */
  codeChallenge: string;
  /** code challenge method (S256) */
  codeChallengeMethod: string;
  /** requested scopes */
  scope: string;
  /** expiration timestamp */
  expiresAt: number;
  /** resource parameter (RFC 8707) */
  resource?: string;
}

/** issued access token entry */
interface AccessToken {
  /** client that owns the token */
  clientId: string;
  /** granted scopes */
  scope: string;
  /** expiration timestamp */
  expiresAt: number;
}

/** issued refresh token entry */
interface RefreshToken {
  /** client that owns the token */
  clientId: string;
  /** granted scopes */
  scope: string;
}

/** entries of the mock server, each by the value handed to the client */
export const store = {
  clients: new Map<string, RegisteredClient>(),
  codes: new Map<string, AuthorizationCode>(),
  accessTokens: new Map<string, AccessToken>(),
  refreshTokens: new Map<string, RefreshToken>(),
};

/** forgets everything, so that the next server starts from scratch */
export function clearStore(): void {
  for (const entries of Object.values(store)) {
    entries.clear();
  }
}

/**
 * generates a cryptographically random string
 * @param length number of bytes of randomness
 * @returns hex-encoded random string
 */
export function generateRandom(length: number): string {
  return randomBytes(length).toString('hex');
}

/**
 * issues an access token together with a refresh token
 * @param clientId client the tokens belong to
 * @param scope scopes granted to the client
 * @returns token response as defined by RFC 6749
 */
export function issueTokens(
  clientId: string,
  scope: string,
): Record<string, unknown> {
  const accessToken = generateRandom(TOKEN_BYTES);
  const refreshToken = generateRandom(TOKEN_BYTES);

  store.accessTokens.set(accessToken, {
    clientId,
    scope,
    expiresAt: Date.now() + TOKEN_EXPIRY_SECONDS * MS_PER_SECOND,
  });
  store.refreshTokens.set(refreshToken, { clientId, scope });

  return {
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: TOKEN_EXPIRY_SECONDS,
    refresh_token: refreshToken,
    scope,
  };
}

/**
 * validates an access token against the mock server's stored tokens
 * @param token access token to validate
 * @returns the token entry if valid, or null if invalid/expired
 */
export function validateAccessToken(token: string): AccessToken | null {
  const stored = store.accessTokens.get(token);

  if (!stored) {
    return null;
  }

  if (Date.now() > stored.expiresAt) {
    store.accessTokens.delete(token);

    return null;
  }

  return stored;
}

/**
 * checks if an access token has the required scope
 * @param token access token to check
 * @param requiredScope scope string to check for
 * @returns true if the token has the required scope
 */
export function tokenHasScope(token: string, requiredScope: string): boolean {
  const scopes = validateAccessToken(token)?.scope.split(' ') ?? [];

  return scopes.includes(requiredScope);
}
