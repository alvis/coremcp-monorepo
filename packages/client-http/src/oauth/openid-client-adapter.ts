import { ExternalError } from '#errors';

import { parseWWWAuthenticate } from './header-parser';
import {
  fetchResourceMetadata,
  fetchResourceMetadataFromUrl,
} from './resource-metadata';
import { assertSecureUrl } from './secure-url';

import type {
  AuthorizationServerMetadata,
  OAuthTokenResponse,
  ProtectedResourceMetadata,
} from './types';

/**
 * discovery result containing both authorization server and resource metadata
 *
 * combines OAuth authorization server configuration with protected resource
 * metadata for complete OAuth flow setup following RFC 8414 and RFC 9728
 */
export interface DiscoveryResult {
  /** authorization server metadata with token endpoints */
  authServerMetadata: AuthorizationServerMetadata;
  /** protected resource metadata with authorization servers */
  resourceMetadata: ProtectedResourceMetadata;
  /** scopes the challenge asks for, which outrank the ones in the metadata */
  challengedScopes?: string[];
}

/** what a challenge is resolved against */
export interface DiscoveryTarget {
  /** address of the MCP server that sent the challenge */
  serverUrl: string;
  /** issuer the client is registered with, which has to be offered by the server */
  issuer?: string;
}

/** client and parameters an authorization URL is built from */
export interface AuthorizationUrlRequest {
  /** OAuth client identifier */
  clientId: string;
  /** callback URL for authorization response */
  redirectUri: string;
  /** OAuth scopes to request */
  scopes?: string[];
  /** CSRF protection state parameter */
  state?: string;
  /** resource indicator per RFC 8707 */
  resource?: string;
}

/** authorization code and what is needed to redeem it */
export interface AuthorizationCodeGrant {
  /** OAuth client identifier */
  clientId: string;
  /** callback URL matching authorization request */
  redirectUri: string;
  /** authorization code from callback */
  code: string;
  /** PKCE code verifier from authorization request */
  codeVerifier: string;
  /** resource the token is for, per RFC 8707 */
  resource: string;
}

/** refresh token and what is needed to redeem it */
export interface RefreshTokenGrant {
  /** OAuth client identifier */
  clientId: string;
  /** refresh token from previous token response */
  refreshToken: string;
  /** resource the token is for, per RFC 8707 */
  resource: string;
}

const AUTH_SERVER_METADATA_PATH = '/.well-known/oauth-authorization-server';
const OPENID_CONFIGURATION_PATH = '/.well-known/openid-configuration';

/**
 * lists the well-known URLs a metadata document may live at, in order of priority
 * @param issuer issuer URL of the authorization server
 * @returns URLs to try one after the other
 */
function listMetadataUrls(issuer: string): string[] {
  const { origin, pathname } = new URL(issuer);
  const path = pathname.replace(/\/$/, '');

  return [
    `${origin}${AUTH_SERVER_METADATA_PATH}${path}`,
    `${origin}${OPENID_CONFIGURATION_PATH}${path}`,
    ...(path ? [`${origin}${path}${OPENID_CONFIGURATION_PATH}`] : []),
  ];
}

/**
 * reads one authorization server metadata document
 * @param metadataUrl well-known URL to read
 * @param issuer issuer the document has to be about
 * @returns authorization server metadata document
 * @throws {ExternalError} when the document is unusable or speaks for another issuer
 */
async function fetchAuthorizationServerMetadata(
  metadataUrl: string,
  issuer: string,
): Promise<AuthorizationServerMetadata> {
  const response = await fetch(metadataUrl);

  if (!response.ok) {
    throw new ExternalError(
      `Failed to fetch authorization server metadata: ${response.status} ${response.statusText}`,
    );
  }

  let metadata: AuthorizationServerMetadata;

  try {
    metadata = (await response.json()) as AuthorizationServerMetadata;
  } catch {
    // some servers answer every unknown path with a web page
    throw new ExternalError(`Metadata at ${metadataUrl} is not JSON`);
  }

  // anyone could claim to be somebody else's issuer (RFC 8414 section 3.3)
  if (metadata.issuer !== issuer) {
    throw new ExternalError(
      `Metadata at ${metadataUrl} belongs to issuer ${metadata.issuer}`,
    );
  }

  assertSecureUrl(metadata.token_endpoint, 'token endpoint');
  assertSecureUrl(metadata.authorization_endpoint, 'authorization endpoint');

  return metadata;
}

/**
 * finds the metadata of an authorization server from its issuer
 * @param issuer issuer URL of the authorization server
 * @returns authorization server metadata document
 */
async function discoverAuthorizationServerMetadata(
  issuer: string,
): Promise<AuthorizationServerMetadata> {
  assertSecureUrl(issuer, 'authorization server');

  const failures: string[] = [];

  for (const metadataUrl of listMetadataUrls(issuer)) {
    try {
      return await fetchAuthorizationServerMetadata(metadataUrl, issuer);
    } catch (error) {
      // an unusable document only rules out this candidate
      if (!(error instanceof ExternalError)) {
        throw error;
      }

      failures.push(error.message);
    }
  }

  throw new ExternalError(
    `Failed to discover authorization server metadata for issuer ${issuer}: ${failures.join(', ')}`,
  );
}

/**
 * reads the metadata of the protected resource a challenge is about
 * @param serverUrl address of the MCP server that sent the challenge
 * @param metadataUrl metadata URL named by the challenge, if any
 * @returns metadata that is known to describe the server
 * @throws {ExternalError} when the metadata describes something else
 */
async function discoverResourceMetadata(
  serverUrl: string,
  metadataUrl?: string,
): Promise<ProtectedResourceMetadata> {
  const metadata = metadataUrl
    ? await fetchResourceMetadataFromUrl(metadataUrl)
    : await fetchResourceMetadata(serverUrl);

  // a server naming somebody else's resource would receive tokens made for it
  if (!isWithinResource(serverUrl, metadata.resource)) {
    throw new ExternalError(
      `Resource metadata of ${serverUrl} describes another resource: ${metadata.resource}`,
    );
  }

  return metadata;
}

/**
 * checks whether a server is, or is part of, a protected resource
 * @param serverUrl address of the MCP server
 * @param resource resource identifier from the metadata
 * @returns whether a token for the resource is meant for the server
 */
function isWithinResource(serverUrl: string, resource: string): boolean {
  if (!URL.canParse(resource)) {
    return false;
  }

  const server = new URL(serverUrl);
  const { origin, pathname } = new URL(resource);
  const path = pathname.replace(/\/$/, '');

  return (
    server.origin === origin &&
    (server.pathname === path || server.pathname.startsWith(`${path}/`))
  );
}

/**
 * discovers OAuth configuration from WWW-Authenticate challenge header
 *
 * bridges MCP OAuth requirements with openid-client library by parsing
 * WWW-Authenticate header, fetching RFC 9728 resource metadata, and
 * discovering authorization server metadata following RFC 8414
 *
 * implements complete OAuth 2.1 discovery flow:
 * 1. parse WWW-Authenticate header for resource metadata URL
 * 2. fetch protected resource metadata (RFC 9728), from its well-known URL when the header names none
 * 3. discover authorization server metadata (RFC 8414)
 * 4. return combined configuration for authorization flow
 * @param challengeHeader WWW-Authenticate header value from 401 response
 * @param target server that sent the challenge and issuer the client knows
 * @returns discovery result with both AS and resource metadata
 * @throws {import('#errors').ExternalError} when discovery fails or metadata is invalid
 * @example
 * ```typescript
 * const header = 'Bearer resource_metadata="https://mcp.example.com/.well-known/oauth-protected-resource"';
 * const { authServerMetadata, resourceMetadata } = await discoverFromChallenge(header, {
 *   serverUrl: 'https://mcp.example.com',
 * });
 *
 * console.log(authServerMetadata.authorization_endpoint);
 * console.log(resourceMetadata.scopes_supported);
 * ```
 */
export async function discoverFromChallenge(
  challengeHeader: string,
  target: DiscoveryTarget,
): Promise<DiscoveryResult> {
  const { serverUrl, issuer } = target;
  const challenge = parseWWWAuthenticate(challengeHeader);
  const resourceMetadata = await discoverResourceMetadata(
    serverUrl,
    challenge.resourceMetadata,
  );

  const authServerUrls = resourceMetadata.authorization_servers ?? [];
  const authServerUrl = issuer ?? authServerUrls[0];

  if (!authServerUrl) {
    throw new ExternalError('Resource metadata missing authorization servers');
  }

  // a client ID means nothing, or something else, to another issuer
  if (!authServerUrls.includes(authServerUrl)) {
    throw new ExternalError(
      `The client is registered with ${authServerUrl}, but ${serverUrl} only accepts ${authServerUrls.join(', ')}`,
    );
  }

  try {
    const authServerMetadata =
      await discoverAuthorizationServerMetadata(authServerUrl);

    return {
      authServerMetadata,
      resourceMetadata,
      challengedScopes: challenge.scopes,
    };
  } catch (error) {
    if (error instanceof ExternalError) {
      throw error;
    }

    throw new ExternalError(
      `Failed to discover authorization server: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * creates OAuth authorization URL with PKCE for user consent
 *
 * wraps openid-client authorization URL generation with MCP-specific
 * parameters including resource indicator (RFC 8707) for confused deputy
 * attack prevention and PKCE challenge (RFC 7636) for public client security
 * @param authServerMetadata authorization server configuration
 * @param request client and optional parameters for the authorization request
 * @returns authorization URL and PKCE code verifier
 * @throws {import('#errors').ExternalError} when URL generation fails
 * @example
 * ```typescript
 * const result = await createAuthorizationUrl(
 *   authServerMetadata,
 *   {
 *     clientId: 'client-id',
 *     redirectUri: 'https://app.example.com/callback',
 *     scopes: ['files:read', 'files:write'],
 *     resource: 'https://mcp.example.com',
 *   }
 * );
 *
 * console.log(result.authorizationUrl); // URL for user
 * console.log(result.codeVerifier); // Store for token exchange
 * ```
 */
export async function createAuthorizationUrl(
  authServerMetadata: AuthorizationServerMetadata,
  request: AuthorizationUrlRequest,
): Promise<{ authorizationUrl: string; codeVerifier: string }> {
  const { clientId, redirectUri, scopes, state, resource } = request;

  if (!authServerMetadata.code_challenge_methods_supported?.includes('S256')) {
    throw new ExternalError(
      `Authorization server ${authServerMetadata.issuer} does not support PKCE with S256`,
    );
  }

  try {
    // Import openid-client PKCE utilities
    const { randomPKCECodeVerifier, calculatePKCECodeChallenge } =
      await import('openid-client');

    // Generate PKCE code verifier and challenge
    const codeVerifier = randomPKCECodeVerifier();
    const codeChallenge = await calculatePKCECodeChallenge(codeVerifier);

    // Build authorization URL
    if (!authServerMetadata.authorization_endpoint) {
      throw new ExternalError(
        'Authorization server metadata missing authorization_endpoint',
      );
    }

    const url = new URL(authServerMetadata.authorization_endpoint);
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');

    // Add optional parameters
    if (state) {
      url.searchParams.set('state', state);
    }

    if (scopes && scopes.length > 0) {
      url.searchParams.set('scope', scopes.join(' '));
    }

    if (resource) {
      url.searchParams.set('resource', resource);
    }

    return {
      authorizationUrl: url.href,
      codeVerifier,
    };
  } catch (error) {
    if (error instanceof ExternalError) {
      throw error;
    }

    throw new ExternalError(
      `Failed to create authorization URL: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * exchanges authorization code for access token
 *
 * wraps openid-client token exchange with PKCE code verifier validation
 * following RFC 7636 to complete the authorization code flow
 * @param authServerMetadata authorization server configuration
 * @param grant client and authorization code to exchange
 * @returns OAuth token response with access token and optional refresh token
 * @throws {import('#errors').ExternalError} when token exchange fails
 * @example
 * ```typescript
 * const tokens = await exchangeAuthorizationCode(
 *   authServerMetadata,
 *   {
 *     clientId: 'client-id',
 *     redirectUri: 'https://app.example.com/callback',
 *     code: 'authorization-code',
 *     codeVerifier: 'code-verifier-from-authorization',
 *     resource: 'https://mcp.example.com',
 *   }
 * );
 *
 * console.log(tokens.access_token);
 * console.log(tokens.refresh_token);
 * ```
 */
export async function exchangeAuthorizationCode(
  authServerMetadata: AuthorizationServerMetadata,
  grant: AuthorizationCodeGrant,
): Promise<OAuthTokenResponse> {
  const { clientId, redirectUri, code, codeVerifier, resource } = grant;

  try {
    // Build token request body
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: clientId,
      code_verifier: codeVerifier,
      resource,
    });

    // Make token exchange request
    const response = await fetch(authServerMetadata.token_endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new ExternalError(
        `Token exchange failed: ${response.status} ${response.statusText} - ${errorText}`,
      );
    }

    const tokenResponse = (await response.json()) as OAuthTokenResponse;

    return tokenResponse;
  } catch (error) {
    if (error instanceof ExternalError) {
      throw error;
    }

    throw new ExternalError(
      `Failed to exchange authorization code: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * refreshes access token using refresh token
 *
 * wraps openid-client refresh token grant to obtain new access token
 * without requiring user interaction following RFC 6749 Section 6
 * @param authServerMetadata authorization server configuration
 * @param grant client and refresh token to exchange
 * @returns OAuth token response with new access token
 * @throws {import('#errors').ExternalError} when token refresh fails
 * @example
 * ```typescript
 * const tokens = await refreshAccessToken(
 *   authServerMetadata,
 *   {
 *     clientId: 'client-id',
 *     refreshToken: 'refresh-token-value',
 *     resource: 'https://mcp.example.com',
 *   }
 * );
 *
 * console.log(tokens.access_token); // New access token
 * ```
 */
export async function refreshAccessToken(
  authServerMetadata: AuthorizationServerMetadata,
  grant: RefreshTokenGrant,
): Promise<OAuthTokenResponse> {
  const { clientId, refreshToken, resource } = grant;

  try {
    // Build refresh token request body
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: clientId,
      resource,
    });

    // Make token refresh request
    const response = await fetch(authServerMetadata.token_endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new ExternalError(
        `Token refresh failed: ${response.status} ${response.statusText} - ${errorText}`,
      );
    }

    const tokenResponse = (await response.json()) as OAuthTokenResponse;

    return tokenResponse;
  } catch (error) {
    if (error instanceof ExternalError) {
      throw error;
    }

    throw new ExternalError(
      `Failed to refresh access token: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
