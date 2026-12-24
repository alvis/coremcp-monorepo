import type { JsonRpcMessage } from '#jsonrpc';

import type { MessageValidator } from './types';

/**
 * asserts a message part is a plain object
 * @param value message part to check
 * @param name path of the part, used in the error message
 */
export function assertObject(
  value: unknown,
  name: string,
): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Validation error for ${name}: must be an object`);
  }
}

/**
 * asserts a message part is a string
 * @param value message part to check
 * @param name path of the part, used in the error message
 */
export function assertString(
  value: unknown,
  name: string,
): asserts value is string {
  if (typeof value !== 'string') {
    throw new TypeError(`Validation error for ${name}: must be a string`);
  }
}

/**
 * asserts a message part is a number
 * @param value message part to check
 * @param name path of the part, used in the error message
 */
export function assertNumber(
  value: unknown,
  name: string,
): asserts value is number {
  if (typeof value !== 'number') {
    throw new TypeError(`Validation error for ${name}: must be a number`);
  }
}

/**
 * asserts a message part has the fields every task carries
 * @param task message part to check
 * @param name path of the part, used in the error message
 */
export function assertTaskShape(task: unknown, name: string): void {
  assertObject(task, name);
  assertString(task.taskId, `${name}.taskId`);
  assertString(task.status, `${name}.status`);
  assertString(task.createdAt, `${name}.createdAt`);
  assertString(task.lastUpdatedAt, `${name}.lastUpdatedAt`);

  if (task.ttl !== null && typeof task.ttl !== 'number') {
    throw new Error(`Validation error for ${name}.ttl: must be a number|null`);
  }
}

/**
 * wraps a validation callback in a MessageValidator that casts via unconstrained generic after validation passes
 * @param validate throws when the message is malformed
 * @returns validator that returns the message once it passes
 */
export function createAssertionValidator<M>(
  validate: (message: JsonRpcMessage) => void,
): MessageValidator<M> {
  return (message: JsonRpcMessage): M => {
    validate(message);

    return message as M;
  };
}
