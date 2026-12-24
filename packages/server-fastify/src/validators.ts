import { MCP_ERROR_CODES, SESSION_PROTOCOL_VERSIONS } from '@coremcp/protocol';

import {
  HTTP_BAD_REQUEST,
  HTTP_FORBIDDEN,
  HTTP_METHOD_NOT_ALLOWED,
  HTTP_NOT_ACCEPTABLE,
  HTTP_UNSUPPORTED_MEDIA_TYPE,
} from '#constants/http';

import { HTTPError } from '#errors';
import { inferBaseUrlFromRequest } from '#request-context';
import { isStatelessExchange } from '#stateless/detection';

import type { FastifyRequest } from 'fastify';

/**
 * validates mcp protocol version from request headers
 * @param protocolVersion the protocol version to check against
 */
export function validateProtocolVersion(protocolVersion?: string): void {
  if (
    (SESSION_PROTOCOL_VERSIONS as Readonly<Array<string | undefined>>).includes(
      protocolVersion,
    )
  ) {
    return;
  }

  const supportedVersions = SESSION_PROTOCOL_VERSIONS.join(', ');

  throw new HTTPError({
    code: HTTP_BAD_REQUEST,
    body: {
      jsonrpc: '2.0',
      id: null,
      error: {
        code: MCP_ERROR_CODES.TOOL_ERROR,
        message: `Bad Request: Unsupported protocol version (supported versions: ${supportedVersions})`,
      },
    },
  });
}

/**
 * asserts that a client reading or ending a session can have one
 * @param request the fastify request object
 * @throws {HTTPError} when the protocol version of the client only knows POST
 */
export function validateSessionMethod(request: FastifyRequest): void {
  if (isStatelessExchange(request)) {
    throw new HTTPError({
      code: HTTP_METHOD_NOT_ALLOWED,
      headers: { allow: 'POST' },
      body: {
        jsonrpc: '2.0',
        id: null,
        error: {
          code: MCP_ERROR_CODES.INVALID_REQUEST,
          message: 'Method Not Allowed: this protocol version only uses POST',
        },
      },
    });
  }
}

/**
 * validates request content type for json-rpc
 * @param request the fastify request object
 */
export function validateContentType(request: FastifyRequest): void {
  const contentType = request.headers['content-type'];

  if (!contentType?.includes('application/json')) {
    throw new HTTPError({
      code: HTTP_UNSUPPORTED_MEDIA_TYPE,
      body: {
        jsonrpc: '2.0',
        id: null,
        error: {
          code: MCP_ERROR_CODES.TOOL_ERROR,
          message:
            'Unsupported Media Type: Content-Type must be application/json',
        },
      },
    });
  }
}

/**
 * validates accept header for json responses
 * @param request the fastify request object
 * @param accepts array of accepted content types
 */
export function validateAcceptHeader(
  request: FastifyRequest,
  accepts: string[],
): void {
  const accept = request.headers.accept;

  // per RFC 9110 §12.5.1, a missing Accept header means the client accepts
  // any media type; a wildcard */* similarly accepts everything
  if (!accept || accept.includes('*/*')) {
    return;
  }

  const hasValidAccept = accepts.some((type) => accept.includes(type));

  if (!hasValidAccept) {
    throw new HTTPError({
      code: HTTP_NOT_ACCEPTABLE,
      body: {
        jsonrpc: '2.0',
        id: null,
        error: {
          code: MCP_ERROR_CODES.TOOL_ERROR,
          message: `Not Acceptable: Client must accept ${accepts.join(' or ')}`,
        },
      },
    });
  }
}

/**
 * validates the origin header against the expected base url
 * @param request the fastify request object
 */
export function validateOrigin(request: FastifyRequest): void {
  const origin = request.headers.origin;
  if (!origin) {
    return;
  } // no Origin = not a browser CORS request

  const expectedOrigin = inferBaseUrlFromRequest(request);
  if (origin !== expectedOrigin) {
    throw new HTTPError({
      code: HTTP_FORBIDDEN,
      body: {
        jsonrpc: '2.0',
        id: null,
        error: {
          code: MCP_ERROR_CODES.TOOL_ERROR,
          message: 'Forbidden: invalid Origin header',
        },
      },
    });
  }
}
