import { MCP_ERROR_CODES } from '@coremcp/protocol';

import type { JsonRpcErrorData } from '@coremcp/protocol';

import type { Status, StatusInfo } from '#types';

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
