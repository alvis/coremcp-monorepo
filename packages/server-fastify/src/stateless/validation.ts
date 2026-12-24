/**
 * comparison of a request's headers with its body
 * @module
 * @see https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http#server-validation
 */

import {
  decodeHeaderValue,
  getHeaderParameters,
  getRequestName,
  JsonRpcError,
  MCP_ERROR_CODES,
  readHeaderParameter,
  REQUEST_HEADERS,
} from '@coremcp/protocol';

import { lastHeader } from '#request-context';

import type { IncomingHttpHeaders } from 'node:http';

import type { JsonRpcRequestEnvelope, Tool } from '@coremcp/protocol';

/** value of the body a header should repeat, undefined when there is none */
type ExpectedValue = string | number | boolean | undefined;

/**
 * asserts that the headers every request needs match its body
 *
 * a proxy may have routed or allowed the request because of its headers, so
 * they must not say anything else than the body.
 * @param headers headers the request came with
 * @param message request in the body
 * @param protocolVersion protocol version named in the body
 * @throws {JsonRpcError} when a header is missing, malformed or different
 */
export function validateRequestHeaders(
  headers: IncomingHttpHeaders,
  message: JsonRpcRequestEnvelope,
  protocolVersion: string,
): void {
  const { PROTOCOL_VERSION, METHOD, NAME } = REQUEST_HEADERS;

  assertPlainHeader(headers, PROTOCOL_VERSION, protocolVersion);
  assertPlainHeader(headers, METHOD, message.method);

  const name = getRequestName(message.method, message.params);

  // a request that should have a name but has none is not valid either, which
  // the schema of the method reports better
  if (name !== undefined) {
    assertHeader(headers, NAME, name);
  }
}

/**
 * asserts that the headers mirroring tool parameters match the arguments
 * @param headers headers the request came with
 * @param message tool call in the body
 * @param tool definition of the tool that is called
 * @throws {JsonRpcError} when a header is missing, malformed or different
 */
export function validateParameterHeaders(
  headers: IncomingHttpHeaders,
  message: JsonRpcRequestEnvelope,
  tool: Tool,
): void {
  const { arguments: toolArguments } = message.params as {
    arguments?: unknown;
  };

  for (const parameter of getHeaderParameters(tool.inputSchema)) {
    assertHeader(
      headers,
      parameter.header,
      readHeaderParameter(parameter, toolArguments),
    );
  }
}

/**
 * asserts that a header repeats a value literally
 * @param headers headers the request came with
 * @param header header to check
 * @param expected value of the body
 */
function assertPlainHeader(
  headers: IncomingHttpHeaders,
  header: string,
  expected: string,
): void {
  const actual = lastHeader(headers, header);

  if (actual !== expected) {
    throw createMismatchError(header, actual, expected);
  }
}

/**
 * asserts that a header repeats a value, which may be encoded
 * @param headers headers the request came with
 * @param header header to check
 * @param expected value of the body
 */
function assertHeader(
  headers: IncomingHttpHeaders,
  header: string,
  expected: ExpectedValue,
): void {
  const raw = lastHeader(headers, header);
  const actual = raw === undefined ? undefined : decodeHeaderValue(raw);
  const isEqual =
    typeof expected === 'number'
      ? // 42.0 and 42 are the same number
        actual !== undefined &&
        actual.trim() !== '' &&
        Number(actual) === expected
      : actual === (expected === undefined ? undefined : String(expected));

  // a malformed header decodes to nothing, which is not the same as no header
  if (!isEqual || (raw !== undefined && actual === undefined)) {
    throw createMismatchError(header, raw, expected);
  }
}

/**
 * creates the error for a header that does not repeat the body
 * @param header header that is wrong
 * @param actual content of the header
 * @param expected value of the body
 * @returns error naming both values
 */
function createMismatchError(
  header: string,
  actual: string | undefined,
  expected: ExpectedValue,
): JsonRpcError {
  const value = expected === undefined ? '(none)' : JSON.stringify(expected);
  const problem =
    actual === undefined
      ? `${header} header is required`
      : `${header} header value ${JSON.stringify(actual)} does not match body value ${value}`;

  return new JsonRpcError({
    code: MCP_ERROR_CODES.HEADER_MISMATCH,
    message: `Header mismatch: ${problem}`,
  });
}
