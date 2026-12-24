/** JSON-RPC messages as the raw clients write and read them */

import { JSONRPC_VERSION } from '@coremcp/protocol';

import type { RequestId } from '@coremcp/protocol';

/** request or notification, depending on whether there is an id */
export interface JsonRpcRequestMessage {
  /** JSON-RPC version identifier */
  jsonrpc: string;
  /** request identifier, absent for notifications */
  id?: RequestId;
  /** method name to invoke */
  method: string;
  /** optional parameters for the method */
  params?: unknown;
}

/** answer to a request */
export interface JsonRpcResponseMessage {
  /** JSON-RPC version identifier */
  jsonrpc: string;
  /** request identifier matching the original request */
  id: RequestId;
  /** successful result payload */
  result?: unknown;
  /** error payload when the request failed */
  error?: {
    /** numeric error code */
    code: number;
    /** human-readable error description */
    message: string;
    /** optional additional error data */
    data?: unknown;
  };
}

/**
 * builds a request, or a notification when there is no id
 * @param method JSON-RPC method name
 * @param params optional parameters for the method
 * @param id identifier the server repeats in its answer
 * @returns message ready to be sent
 */
export function buildMessage(
  method: string,
  params?: Record<string, unknown>,
  id?: RequestId,
): JsonRpcRequestMessage {
  return {
    jsonrpc: JSONRPC_VERSION,
    ...(id !== undefined && { id }),
    method,
    ...(params && { params }),
  };
}

/**
 * takes the result out of an answer
 * @param response answer to a request
 * @returns result payload
 * @throws {Error} when the answer reports an error
 */
export function unwrapResult(response: JsonRpcResponseMessage): unknown {
  const { error, result } = response;

  if (error) {
    throw new Error(`JSON-RPC error ${error.code}: ${error.message}`);
  }

  return result;
}
