import { Ajv } from 'ajv';

import { SUPPORTED_PROTOCOL_VERSIONS } from '#constants';

import {
  jsonRpcErrorMessageSchema,
  jsonRpcNotificationMessageSchema,
  jsonRpcRequestMessageSchema,
  jsonRpcResponseMessageSchema,
} from '#jsonrpc';
import { negotiateProtocolVersion } from '#negotiate-version';

import {
  createNotificationValidators,
  createRequestValidators,
  createResultValidators,
} from './validations/schema';
import { extendValidators } from './validations/v2025-11-25';

import type { JsonRpcMessage } from '#jsonrpc';

import type { VersionedValidator } from './validations/types';

export { createMessageValidator } from './validations/schema';
export type { MessageValidator, VersionedValidator } from './validations/types';

const validateJsonRpcMessageWithoutErrorThrown = new Ajv({
  strict: false,
}).compile<JsonRpcMessage>({
  anyOf: [
    jsonRpcRequestMessageSchema,
    jsonRpcResponseMessageSchema,
    jsonRpcNotificationMessageSchema,
    jsonRpcErrorMessageSchema,
  ],
});

/**
 * retrieves version-specific JSON schema validators
 * @param version MCP protocol version
 * @returns promise resolving to validation functions for the specified version
 */
export async function getVersionedValidators(
  version: string,
): Promise<VersionedValidator> {
  const negotiated = negotiateProtocolVersion(
    version,
    SUPPORTED_PROTOCOL_VERSIONS,
  );

  const ajv = new Ajv({
    schemas: [await import(`./schemas/${negotiated}/schema.json`)],
    strict: false, // Allow unknown formats like uri-template, byte, etc.
    allowUnionTypes: true, // Allow union types in JSON schema
  });

  const validators = {
    requests: createRequestValidators(ajv, negotiated),
    results: createResultValidators(ajv, negotiated),
    notifications: createNotificationValidators(ajv, negotiated),
  };

  return negotiated === '2025-11-25'
    ? extendValidators(validators)
    : validators;
}

/**
 * validates JSON-RPC message structure and returns typed envelope
 * @param message the message to validate
 * @returns validated JSON-RPC message
 */
export function validateJsonRpcMessage(message: unknown): JsonRpcMessage {
  if (!validateJsonRpcMessageWithoutErrorThrown(message)) {
    throw new Error(
      `Invalid JSON-RPC message: ${new Ajv().errorsText(validateJsonRpcMessageWithoutErrorThrown.errors)}`,
    );
  }

  return message;
}
