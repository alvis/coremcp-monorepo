import { Ajv } from 'ajv';
import { Ajv2020 } from 'ajv/dist/2020.js';

import {
  SESSION_PROTOCOL_VERSIONS,
  STATELESS_PROTOCOL_VERSIONS,
} from '#constants';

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
import { acceptInputRequired } from './validations/v2026-07-28';

import type { AnySchemaObject } from 'ajv';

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

/** validators already created, as compiling a schema is too slow to repeat for every message */
const versionedValidators = new Map<string, Promise<VersionedValidator>>();

/**
 * retrieves version-specific JSON schema validators
 * @param version MCP protocol version, where an unknown one is read as the newest session version
 * @returns promise resolving to validation functions for the specified version
 */
export async function getVersionedValidators(
  version: string,
): Promise<VersionedValidator> {
  const known = isStatelessVersion(version)
    ? version
    : negotiateProtocolVersion(version, SESSION_PROTOCOL_VERSIONS);
  const existing = versionedValidators.get(known);

  if (existing) {
    return existing;
  }

  const validators = createVersionedValidators(known);
  versionedValidators.set(known, validators);

  return validators;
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

/**
 * creates the validators of one protocol version
 * @param version protocol version with a schema in this package
 * @returns validation functions for the version
 */
async function createVersionedValidators(
  version: string,
): Promise<VersionedValidator> {
  const isStateless = isStatelessVersion(version);
  const { default: schema } = (await import(
    `./schemas/${version}/schema.json`,
    { with: { type: 'json' } }
  )) as { default: AnySchemaObject };
  const options = {
    schemas: [schema],
    strict: false, // Allow unknown formats like uri-template, byte, etc.
    allowUnionTypes: true, // Allow union types in JSON schema
  };
  const ajv = isStateless ? new Ajv2020(options) : new Ajv(options);

  const validators = {
    requests: createRequestValidators(ajv, version),
    results: createResultValidators(ajv, version),
    notifications: createNotificationValidators(ajv, version),
  };

  if (isStateless) {
    return acceptInputRequired(validators, ajv);
  }

  return version === '2025-11-25' ? extendValidators(validators) : validators;
}

/**
 * tells versions without a handshake from those with one
 * @param version protocol version to look up
 * @returns whether requests of this version carry their own metadata
 */
function isStatelessVersion(version: string): boolean {
  return (STATELESS_PROTOCOL_VERSIONS as readonly string[]).includes(version);
}
