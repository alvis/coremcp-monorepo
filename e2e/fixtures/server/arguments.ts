/** readers for tool and prompt arguments, whose values may have any type */

import type {
  CallToolRequest,
  JsonifibleObject,
  JsonifibleValue,
  ProgressToken,
} from '@coremcp/protocol';

/** arguments as received from a client */
export type Arguments = Record<string, unknown> | undefined;

/**
 * reads a string argument
 * @param args arguments sent by the client
 * @param key argument name to read
 * @param defaultValue fallback for an argument that is missing or of another type
 * @returns the argument, or the fallback
 */
export function extractString(
  args: Arguments,
  key: string,
  defaultValue: string,
): string {
  const value = args?.[key];

  return typeof value === 'string' ? value : defaultValue;
}

/**
 * reads a number argument
 * @param args arguments sent by the client
 * @param key argument name to read
 * @param defaultValue fallback for an argument that is missing or of another type
 * @returns the argument, or the fallback
 */
export function extractNumber(
  args: Arguments,
  key: string,
  defaultValue: number,
): number {
  const value = args?.[key];

  return typeof value === 'number' ? value : defaultValue;
}

/**
 * tells whether a boolean argument is switched on
 * @param args arguments sent by the client
 * @param key argument name to read
 * @returns true only when the client sent `true`
 */
export function isEnabled(args: Arguments, key: string): boolean {
  return args?.[key] === true;
}

/**
 * reads an object argument
 * @param args arguments sent by the client
 * @param key argument name to read
 * @returns the argument, or undefined when it is missing or of another type
 */
export function extractObject(
  args: Arguments,
  key: string,
): JsonifibleObject | undefined {
  const value = args?.[key];

  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonifibleObject)
    : undefined;
}

/**
 * reads an array argument
 * @param args arguments sent by the client
 * @param key argument name to read
 * @returns the argument, or undefined when it is missing or of another type
 */
export function extractArray(
  args: Arguments,
  key: string,
): JsonifibleObject[] | undefined {
  const value = args?.[key];

  return Array.isArray(value) ? (value as JsonifibleObject[]) : undefined;
}

/**
 * reads the progress token of a tool call
 *
 * on the wire `_meta` sits inside the params, while the types place it on the
 * request.
 * @param params tool call request parameters
 * @returns the progress token, or undefined when the client wants no progress
 */
export function extractProgressToken(
  params: CallToolRequest['params'],
): ProgressToken | undefined {
  const meta = (params as Record<string, JsonifibleValue>)._meta;

  if (meta && typeof meta === 'object' && 'progressToken' in meta) {
    const token = (meta as JsonifibleObject).progressToken;

    if (typeof token === 'string' || typeof token === 'number') {
      return token;
    }
  }

  return undefined;
}
