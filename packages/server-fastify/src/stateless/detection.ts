/**
 * detection of requests that need no session
 * @module
 */

import {
  REQUEST_HEADERS,
  STATELESS_PROTOCOL_VERSIONS,
} from '@coremcp/protocol';
import { getStatelessRequest } from '@coremcp/server';

import { lastHeader } from '#request-context';

import type { JsonRpcMessage } from '@coremcp/protocol';
import type { FastifyRequest } from 'fastify';

/**
 * tells requests of protocol versions without sessions from older ones
 *
 * the body decides, as clients of older versions may send any header. a
 * header naming such a version is enough too, so that a client forgetting
 * the metadata in the body learns about it.
 * @param request the fastify request object
 * @returns whether the request is to be handled without a session
 */
export function isStatelessExchange(request: FastifyRequest): boolean {
  const version = lastHeader(request.headers, REQUEST_HEADERS.PROTOCOL_VERSION);

  return (
    (STATELESS_PROTOCOL_VERSIONS as readonly unknown[]).includes(version) ||
    (typeof request.body === 'object' &&
      request.body !== null &&
      getStatelessRequest(request.body as JsonRpcMessage) !== undefined)
  );
}
