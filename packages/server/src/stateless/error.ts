/**
 * errors answered to requests without a session
 * @module
 */

import { MCP_ERROR_CODES } from '@coremcp/protocol';

import { createErrorMessageEnvelope } from '#utilities';

import type { JsonRpcErrorEnvelope, RequestId } from '@coremcp/protocol';

/** resource not found code of the specification until 2025-11-25 */
const LEGACY_RESOURCE_NOT_FOUND = -32_002;

/** url elicitation required code, which only 2025-11-25 has */
const LEGACY_URL_ELICITATION_REQUIRED = -32_042;

/** codes that must not be sent since 2026-07-28, with what replaces them */
const REPLACED_CODES: ReadonlyMap<number, number> = new Map([
  [MCP_ERROR_CODES.RESOURCE_NOT_FOUND, MCP_ERROR_CODES.INVALID_PARAMS],
  [LEGACY_RESOURCE_NOT_FOUND, MCP_ERROR_CODES.INVALID_PARAMS],
  [LEGACY_URL_ELICITATION_REQUIRED, MCP_ERROR_CODES.INVALID_REQUEST],
]);

/**
 * creates an error response, replacing codes the protocol version retired
 * @param requestId request that failed
 * @param exception whatever was thrown while answering it
 * @returns error response ready to be sent
 */
export function createStatelessError(
  requestId: RequestId,
  exception: unknown,
): JsonRpcErrorEnvelope {
  const envelope = createErrorMessageEnvelope(requestId, exception);
  const { error } = envelope;

  return {
    ...envelope,
    error: { ...error, code: REPLACED_CODES.get(error.code) ?? error.code },
  };
}
