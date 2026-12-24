/**
 * @module oauth/oauth-session
 * @file keeps track of what the user has authorized the connector to do
 */

import { ExternalError } from '#errors';

import { handleAuthorizationChallenge } from './authorization-flow';
import { readAuthorizationCode } from './authorization-response';
import { refreshAccessToken } from './openid-client-adapter';
import { exchangeCodeForTokens } from './token-exchange-flow';

import type { Log } from '@coremcp/core';

import type { AuthorizationFlowResult } from './authorization-flow';
import type { TokenRefreshManager } from './token-refresh-manager';
import type { OAuthClientConfig } from './types';

/** configuration of an oauth session */
export interface OAuthSessionParams {
  /** address of the MCP server to be authorized for */
  serverUrl: string;
  /** client the user authorizes */
  client: OAuthClientConfig;
  /** sends the user to an authorization URL */
  onAuth: (url: string) => Promise<void>;
  /** optional logger */
  log?: Log;
}

/** tokens obtained from an authorization server */
export interface OAuthTokens {
  /** token to send along with requests */
  accessToken: string;
  /** token to obtain new access tokens with */
  refreshToken?: string;
}

/** authorization of one client at one MCP server */
export class OAuthSession {
  readonly #params: OAuthSessionParams;
  /** authorization requests the user may still answer, by their state */
  readonly #pending = new Map<string, AuthorizationFlowResult>();
  /** issuer the client ID belongs to */
  #issuer?: string;
  /** every scope requested so far */
  #scopes: string[] = [];
  /** settles once the user has been asked */
  #asking?: Promise<void>;
  #tokenManager?: TokenRefreshManager;

  /**
   * creates a session without any authorization yet
   * @param params configuration of the session
   */
  constructor(params: OAuthSessionParams) {
    this.#params = params;
    this.#issuer = params.client.issuer;
  }

  /**
   * gets an access token, refreshed if it is about to expire
   * @returns token, or undefined if the user has to authorize first
   */
  public async getToken(): Promise<string | undefined> {
    try {
      return await this.#tokenManager?.getValidToken();
    } catch (error) {
      // without a token, the server will ask for a new authorization
      this.#params.log?.('error', 'Token refresh failed', {
        error: error instanceof Error ? error.message : String(error),
      });

      return undefined;
    }
  }

  /**
   * asks the user to authorize, only once for challenges that arrive together
   * @param header WWW-Authenticate header of the challenge
   */
  public async handleChallenge(header: string): Promise<void> {
    this.#asking ??= this.#ask(header).finally(() => {
      this.#asking = undefined;
    });

    await this.#asking;
  }

  /**
   * redeems the answer of the authorization server
   * @param responseUrl URL the user was redirected to, with all of its parameters
   * @returns tokens for the MCP server
   * @throws {ExternalError} when the answer belongs to no request, comes from another server or reports an error
   */
  public async submitResponse(responseUrl: string): Promise<OAuthTokens> {
    const response = new URL(responseUrl).searchParams;
    const state = response.get('state') ?? '';
    const request = this.#pending.get(state);

    if (!request) {
      throw new ExternalError(
        'Authorization response does not belong to a pending authorization request',
      );
    }

    const { authServerMetadata, codeVerifier, resourceMetadata } = request;
    const code = readAuthorizationCode(response, authServerMetadata);
    this.#pending.delete(state); // the code works only once

    const { resource } = resourceMetadata;
    const { redirectUri } = this.#params.client;
    const clientId = this.#getClientId();
    const current: { refreshToken?: string } = {};

    const { accessToken, refreshToken, tokenManager } =
      await exchangeCodeForTokens(
        authServerMetadata,
        { clientId, redirectUri, code, codeVerifier, resource },
        async () => {
          if (!current.refreshToken) {
            throw new ExternalError('No refresh token available');
          }

          const tokens = await refreshAccessToken(authServerMetadata, {
            clientId,
            refreshToken: current.refreshToken,
            resource,
          });
          // servers replace the refresh token of public clients on every use
          current.refreshToken = tokens.refresh_token ?? current.refreshToken;

          return tokens;
        },
      );

    current.refreshToken = refreshToken;
    this.#tokenManager = tokenManager;

    return { accessToken, refreshToken };
  }

  /**
   * sends the user to the authorization server
   * @param header WWW-Authenticate header of the challenge
   */
  async #ask(header: string): Promise<void> {
    const { client, serverUrl, log, onAuth } = this.#params;

    try {
      const request = await handleAuthorizationChallenge(header, {
        serverUrl,
        clientId: this.#getClientId(),
        redirectUri: client.redirectUri,
        additionalScopes: client.additionalScopes,
        previousScopes: this.#scopes,
        issuer: this.#issuer,
      });

      this.#issuer = request.issuer;
      this.#scopes = request.scopes;
      this.#pending.set(request.state, request);

      log?.('debug', 'Discovered OAuth configuration from challenge', {
        issuer: request.issuer,
        scopes: request.scopes,
      });

      await onAuth(request.authorizationUrl);
    } catch (error) {
      log?.('error', 'Failed to handle OAuth challenge', {
        error: error instanceof Error ? error.message : String(error),
        authHeader: header,
      });
      throw error;
    }
  }

  /**
   * gets the client ID, which is only needed once a server wants authorization
   * @returns identifier the authorization server knows the client by
   * @throws {ExternalError} when there is none
   */
  #getClientId(): string {
    const { clientId } = this.#params.client;

    if (!clientId) {
      throw new ExternalError(
        'OAuth client ID not configured for authorization flow',
      );
    }

    return clientId;
  }
}
