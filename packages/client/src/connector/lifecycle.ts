import {
  JSONRPC_VERSION,
  MCP_ERROR_CODES,
  SUPPORTED_PROTOCOL_VERSIONS,
} from '@coremcp/protocol';

import type {
  InitializeRequest,
  JsonRpcErrorData,
  JsonRpcRequestEnvelope,
} from '@coremcp/protocol';

import type { Status, StatusInfo } from '#types';

/**
 * creates the request that opens a connection
 * @param client identity and capabilities to introduce the client with
 * @returns initialize request asking for the newest supported protocol version
 */
export function createInitializeRequest(
  client: Pick<InitializeRequest['params'], 'clientInfo' | 'capabilities'>,
): JsonRpcRequestEnvelope<InitializeRequest> {
  return {
    jsonrpc: JSONRPC_VERSION,
    id: 0, // reserved for the handshake, so later requests count from 1
    method: 'initialize',
    params: { protocolVersion: SUPPORTED_PROTOCOL_VERSIONS[0], ...client },
  };
}

/**
 * answers server requests when the client has no handler for them
 * @returns error telling the server the client takes no requests
 */
export async function rejectServerRequest(): Promise<{
  error: JsonRpcErrorData;
}> {
  return {
    error: {
      code: MCP_ERROR_CODES.INVALID_REQUEST,
      message: 'client side request handling is not enabled',
    },
  };
}

/**
 * describes a connection together with the process holding it
 * @param status current connection status
 * @param transport name of the transport in use
 * @returns snapshot of the connection and process state
 */
export function describeStatus(status: Status, transport: string): StatusInfo {
  return {
    status,
    transport,
    processInfo: {
      pid: process.pid,
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
      uptime: process.uptime(),
    },
    timestamp: new Date().toISOString(),
  };
}
