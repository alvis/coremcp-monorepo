/**
 * metadata every request carries since mcp 2026-07-28
 *
 * without a handshake, a request states its own protocol version and the
 * capabilities of the client behind it.
 * @module
 */

import {
  JsonRpcError,
  MCP_ERROR_CODES,
  META_KEYS,
  STATELESS_PROTOCOL_VERSIONS,
  SUPPORTED_PROTOCOL_VERSIONS,
} from '@coremcp/protocol';

import type {
  ClientCapabilities,
  Implementation,
  JsonRpcMessage,
  JsonRpcRequestEnvelope,
  McpLogLevel,
} from '@coremcp/protocol';

/** methods that only exist without a session, whatever metadata they carry */
const STATELESS_METHODS: ReadonlySet<string> = new Set([
  'server/discover',
  'subscriptions/listen',
]);

/** what a request says about itself and its client */
export interface RequestMetadata {
  /** protocol version the request is written for */
  protocolVersion: string;
  /** capabilities the client offers for this request */
  clientCapabilities: ClientCapabilities;
  /** name and version of the client, when it chose to share them */
  clientInfo?: Implementation;
  /** lowest severity of log messages wanted, none when absent */
  logLevel?: McpLogLevel;
}

/**
 * picks out requests that carry their own metadata instead of a session
 * @param message message received from a client
 * @returns request to answer without a session, undefined for anything else
 */
export function getStatelessRequest(
  message: JsonRpcMessage,
): JsonRpcRequestEnvelope | undefined {
  if (message.method === undefined || message.id === undefined) {
    return undefined;
  }

  return STATELESS_METHODS.has(message.method) ||
    message.params?._meta?.[META_KEYS.PROTOCOL_VERSION] !== undefined
    ? message
    : undefined;
}

/**
 * reads the metadata a request must carry
 * @param message request to answer without a session
 * @returns metadata the request was sent with
 * @throws {JsonRpcError} when a required field is missing or the protocol version is not supported
 */
export function readRequestMetadata(
  message: JsonRpcRequestEnvelope,
): RequestMetadata {
  const meta = message.params?._meta;
  const protocolVersion = meta?.[META_KEYS.PROTOCOL_VERSION];
  const clientCapabilities = meta?.[META_KEYS.CLIENT_CAPABILITIES];

  if (typeof protocolVersion !== 'string') {
    throw createMissingFieldError(META_KEYS.PROTOCOL_VERSION);
  }

  if (
    !(STATELESS_PROTOCOL_VERSIONS as readonly string[]).includes(
      protocolVersion,
    )
  ) {
    throw new JsonRpcError({
      code: MCP_ERROR_CODES.UNSUPPORTED_PROTOCOL_VERSION,
      message: 'Unsupported protocol version',
      data: {
        supported: [...SUPPORTED_PROTOCOL_VERSIONS],
        requested: protocolVersion,
      },
    });
  }

  if (!clientCapabilities || typeof clientCapabilities !== 'object') {
    throw createMissingFieldError(META_KEYS.CLIENT_CAPABILITIES);
  }

  return {
    protocolVersion,
    clientCapabilities,
    clientInfo: meta[META_KEYS.CLIENT_INFO],
    logLevel: meta[META_KEYS.LOG_LEVEL],
  };
}

/**
 * creates the error for a request that lacks a required metadata field
 * @param field `_meta` key the request should have had
 * @returns invalid params error naming the field
 */
function createMissingFieldError(field: string): JsonRpcError {
  return new JsonRpcError({
    code: MCP_ERROR_CODES.INVALID_PARAMS,
    message: `Missing required _meta field: ${field}`,
  });
}
