import type { JsonifibleObject, JsonObject } from '@coremcp/protocol';

/** object tags whose content JSON cannot represent */
const OPAQUE_OBJECT_TAGS = new Set([
  '[object WeakMap]',
  '[object WeakSet]',
  '[object Map]',
  '[object Set]',
]);

/**
 * converts any error caught in a try-catch block to a json-compatible format
 * @param error any value that was thrown/caught
 * @returns a json-serializable representation of the error
 */
export function jsonifyError(error: unknown): JsonifibleObject {
  const type = typeof error;

  switch (typeof error) {
    case 'object':
      if (error instanceof Error) {
        return {
          type: 'Error',
          name: error.name,
          message: error.message,
          stack: error.stack,
          ...(error instanceof AggregateError && {
            errors: error.errors.map(jsonifyError),
          }),
          ...('cause' in error &&
            error.cause !== undefined && { cause: jsonifyError(error.cause) }),
        };
      }

      return error === null
        ? { type: 'null', value: error }
        : jsonifyObject(error);
    case 'boolean':
    case 'number':
    case 'string':
    case 'undefined':
      return { type, value: error };
    case 'function':
      return { type, name: error.name || 'anonymous' };
    case 'bigint':
      return { type, value: String(error) };
    case 'symbol':
      return { type, description: error.description };
    default:
      return { type: 'unknown' };
  }
}

/**
 * creates a replacer function that handles circular references
 * @returns function that replaces circular references for json.stringify
 */
function getCircularReplacer(): (key: string, value: unknown) => unknown {
  const seen = new WeakSet();

  return (_key: string, value: unknown) => {
    if (typeof value === 'function') {
      return undefined;
    }
    if (typeof value === 'object' && value !== null) {
      if (seen.has(value)) {
        return '[Circular]';
      }
      seen.add(value);
    }

    return value;
  };
}

/**
 * converts a thrown non-error object to a json-compatible format
 * @param value object that was thrown in place of an error
 * @returns a json-serializable representation of the object
 */
function jsonifyObject(value: object): JsonifibleObject {
  const toString = Object.prototype.toString.call(value);
  if (OPAQUE_OBJECT_TAGS.has(toString)) {
    return { type: 'unknown', toString };
  }

  return {
    type: Array.isArray(value) ? 'array' : 'object',
    value: JSON.parse(
      JSON.stringify(value, getCircularReplacer()),
    ) as JsonObject,
  };
}
