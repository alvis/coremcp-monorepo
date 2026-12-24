/**
 * @module oauth/authorization-response
 * @file checks what comes back from an authorization server
 */

import { ExternalError } from '#errors';

import type { AuthorizationServerMetadata } from './types';

/**
 * takes the authorization code out of an authorization response
 *
 * a response naming another issuer is refused before anything else in it is used,
 * so that a code cannot be sent to a server it does not come from (RFC 9207).
 * @param response query parameters of the redirect back to the client
 * @param authServerMetadata authorization server the user was sent to
 * @returns code to exchange for tokens
 * @throws {ExternalError} when the response is not trustworthy or reports an error
 */
export function readAuthorizationCode(
  response: URLSearchParams,
  authServerMetadata: AuthorizationServerMetadata,
): string {
  const { issuer } = authServerMetadata;
  const isIssuerPromised =
    authServerMetadata.authorization_response_iss_parameter_supported;
  const receivedIssuer = response.get('iss');

  // the comparison is literal on purpose, any normalization would weaken it
  if (receivedIssuer === null ? isIssuerPromised : receivedIssuer !== issuer) {
    throw new ExternalError(
      `Authorization response does not come from ${issuer}`,
    );
  }

  const error = response.get('error');

  if (error) {
    const description = response.get('error_description');

    throw new ExternalError(
      ['Authorization failed:', error, description && `(${description})`]
        .filter(Boolean)
        .join(' '),
    );
  }

  const code = response.get('code');

  if (!code) {
    throw new ExternalError('Authorization response contains no code');
  }

  return code;
}
