/**
 * @module oauth/proxy/handlers/proxy-handlers
 * @description Proxy handler types and factory function.
 * Provides type aliases for each handler, the ProxyHandlers collection interface,
 * and the createProxyHandlers() factory that binds config and storage.
 */

import { handleAuthorize } from './authorize';
import { handleCallback } from './callback';
import { handleIntrospect } from './introspect';
import { handleRevoke } from './revoke';
import { handleToken } from './token';

import type { FastifyReply, FastifyRequest } from 'fastify';

import type { ProxyStorageAdapter } from '../adapter';
import type { OAuthProxyConfig } from '../config';
import type {
  ProxyAuthorizeRequestWire,
  ProxyIntrospectionRequestWire,
  ProxyRevocationRequestWire,
  ProxyTokenRequestWire,
} from '../types';

// TYPES //

/** query parameters for OAuth callback request in wire format (RFC 6749) */
/* eslint-disable @typescript-eslint/naming-convention */
export interface CallbackQueryWire {
  code?: string;
  state?: string;
  error?: string;
  error_description?: string;
  error_uri?: string;
  iss?: string;
}

/** handler function signature for authorization endpoint */
export type AuthorizeHandler = (
  request: FastifyRequest<{ Querystring: ProxyAuthorizeRequestWire }>,
  reply: FastifyReply,
) => Promise<void>;

/** handler function signature for OAuth callback endpoint */
export type CallbackHandler = (
  request: FastifyRequest<{ Querystring: CallbackQueryWire }>,
  reply: FastifyReply,
) => Promise<void>;

/** handler function signature for token endpoint */
export type TokenHandler = (
  request: FastifyRequest<{ Body: ProxyTokenRequestWire }>,
  reply: FastifyReply,
) => Promise<void>;

/** handler function signature for token introspection endpoint */
export type IntrospectHandler = (
  request: FastifyRequest<{ Body: ProxyIntrospectionRequestWire }>,
  reply: FastifyReply,
) => Promise<void>;

/** handler function signature for token revocation endpoint */
export type RevokeHandler = (
  request: FastifyRequest<{ Body: ProxyRevocationRequestWire }>,
  reply: FastifyReply,
) => Promise<void>;
/* eslint-enable @typescript-eslint/naming-convention */

/** collection of bound proxy handler functions for OAuth endpoints */
export interface ProxyHandlers {
  authorize: AuthorizeHandler;
  callback: CallbackHandler;
  token: TokenHandler;
  introspect: IntrospectHandler;
  revoke: RevokeHandler;
}

// FACTORY FUNCTION //

/**
 * creates proxy handlers bound to the given config and storage.
 * @param config OAuth proxy configuration
 * @param storage storage adapter for client and token data
 * @param getBaseUrl finds the base URL clients reach the proxy at
 * @returns collection of bound handler functions
 */
export function createProxyHandlers(
  config: OAuthProxyConfig,
  storage: ProxyStorageAdapter,
  getBaseUrl: (request: FastifyRequest) => string,
): ProxyHandlers {
  return {
    authorize: async (request, reply) =>
      handleAuthorize(request, reply, {
        config,
        storage,
        baseUrl: getBaseUrl(request),
      }),

    callback: async (request, reply) =>
      handleCallback(request, reply, {
        config,
        storage,
        baseUrl: getBaseUrl(request),
      }),

    token: async (request, reply) =>
      handleToken(request, reply, { config, storage }),

    introspect: async (request, reply) =>
      handleIntrospect(request, reply, { config, storage }),

    revoke: async (request, reply) =>
      handleRevoke(request, reply, { config, storage }),
  };
}
