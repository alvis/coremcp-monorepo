/**
 * http headers mirroring parts of a request _(since 2026-07-28)_
 *
 * they let proxies route a request without reading its body. client and
 * server have to derive them the same way, as a server rejects a request
 * whose headers and body disagree.
 * @see https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http#request-metadata
 */

import type { JsonSchema } from '#primitives';

/** names of the headers mirroring parts of a request */
export const REQUEST_HEADERS = {
  /** protocol version the request is written for */
  PROTOCOL_VERSION: 'MCP-Protocol-Version',
  /** method of the request */
  METHOD: 'Mcp-Method',
  /** tool, prompt or resource the request is about */
  NAME: 'Mcp-Name',
  /** start of the headers carrying tool parameters */
  PARAMETER_PREFIX: 'Mcp-Param-',
} as const;

/** tool parameter a client has to mirror into a header */
export interface HeaderParameter {
  /** name of the header, including its prefix */
  header: string;
  /** property names leading to the value in the arguments */
  path: string[];
}

/** value a header can carry */
type HeaderValue = string | number | boolean;

/** keyword mapping a parameter to a header */
const HEADER_KEYWORD = 'x-mcp-header';

/** types a mapped parameter may have */
const HEADER_TYPES: ReadonlySet<unknown> = new Set([
  'string',
  'integer',
  'boolean',
]);

/** keywords holding plain values, in which nothing is a schema */
const VALUE_KEYWORDS: ReadonlySet<string> = new Set([
  'const',
  'default',
  'enum',
  'examples',
]);

/** keywords holding schemas under names of the author's choice */
const NAMED_SCHEMA_KEYWORDS: ReadonlySet<string> = new Set([
  '$defs',
  'definitions',
  'dependentSchemas',
  'patternProperties',
]);

/** characters allowed in the name of a header */
const HEADER_NAME = /^[\w!#$%&'*+.^`|~-]+$/;

/** characters allowed in the value of a header */
const HEADER_VALUE = /^[\t\u{20}-\u{7E}]*$/u;

const ENCODED_PREFIX = '=?base64?';
const ENCODED_SUFFIX = '?=';

/**
 * writes a value the way it goes into a header
 * @param value value from the body of a request
 * @returns the value as it is, or encoded when a header could not carry it
 */
export function encodeHeaderValue(value: HeaderValue): string {
  const text = String(value);

  return HEADER_VALUE.test(text) && text === text.trim() && !isEncoded(text)
    ? text
    : `${ENCODED_PREFIX}${Buffer.from(text, 'utf8').toString('base64')}${ENCODED_SUFFIX}`;
}

/**
 * reads a value back from a header
 * @param text content of the header
 * @returns value the client mirrored, undefined when the header is malformed
 */
export function decodeHeaderValue(text: string): string | undefined {
  if (!HEADER_VALUE.test(text)) {
    return undefined;
  }

  if (!isEncoded(text)) {
    return text;
  }

  const encoded = text.slice(ENCODED_PREFIX.length, -ENCODED_SUFFIX.length);
  const bytes = Buffer.from(encoded, 'base64');

  // decoding skips whatever is not base64, which would let two different
  // headers stand for the same value
  return bytes.toString('base64') === encoded
    ? bytes.toString('utf8')
    : undefined;
}

/**
 * finds what a request is about, which goes into its name header
 * @param method decides which parameter names the request
 * @param params parameters of the request
 * @returns tool or prompt name or resource uri, undefined for other methods
 */
export function getRequestName(
  method: string,
  params: unknown,
): string | undefined {
  const { name, uri } = (params ?? {}) as { name?: string; uri?: string };

  switch (method) {
    case 'tools/call':
    case 'prompts/get':
      return name;
    case 'resources/read':
      return uri;
    default:
      return undefined;
  }
}

/**
 * finds the parameters a tool wants mirrored into headers
 * @param inputSchema schema of the tool's input
 * @returns parameters with the headers they go into
 * @throws {Error} when the schema maps a parameter in a way the specification forbids
 */
export function getHeaderParameters(
  inputSchema: JsonSchema,
): HeaderParameter[] {
  const parameters = [...findHeaderParameters(inputSchema, [])];
  const names = parameters.map(({ header }) => header.toLowerCase());
  const duplicate = parameters.find(
    ({ header }, index) => names.indexOf(header.toLowerCase()) !== index,
  );

  if (duplicate) {
    throw new Error(`${duplicate.header} is used by more than one parameter`);
  }

  return parameters;
}

/**
 * reads the value of a mapped parameter from the arguments of a tool call
 * @param parameter parameter to read
 * @param toolArguments arguments of the tool call
 * @returns value to mirror, undefined when no header should be sent
 */
export function readHeaderParameter(
  parameter: HeaderParameter,
  toolArguments: unknown,
): HeaderValue | undefined {
  let value = toolArguments;

  for (const name of parameter.path) {
    if (!isRecord(value) || !Object.hasOwn(value, name)) {
      return undefined;
    }

    value = value[name];
  }

  return ['string', 'number', 'boolean'].includes(typeof value)
    ? (value as HeaderValue)
    : undefined;
}

/**
 * walks through a schema to find mapped parameters
 * @param schema schema or list of schemas to search
 * @param path property names leading to the schema, undefined once anything but properties was passed
 * @yields {HeaderParameter} parameters with the headers they go into
 */
function* findHeaderParameters(
  schema: unknown,
  path: string[] | undefined,
): Generator<HeaderParameter> {
  if (Array.isArray(schema)) {
    for (const item of schema) {
      yield* findHeaderParameters(item, undefined);
    }
  }

  if (!isRecord(schema)) {
    return;
  }

  if (Object.hasOwn(schema, HEADER_KEYWORD)) {
    yield createHeaderParameter(schema, path);
  }

  const { properties, ...keywords } = schema;

  if (isRecord(properties)) {
    for (const [name, property] of Object.entries(properties)) {
      yield* findHeaderParameters(property, path && [...path, name]);
    }
  }

  // mappings are not allowed anywhere else, so finding one there is an error
  yield* findHeaderParameters(getNestedSchemas(keywords), undefined);
}

/**
 * collects the schemas a schema holds
 * @param keywords keywords of the schema
 * @returns values that are schemas or contain some
 */
function getNestedSchemas(keywords: Record<string, unknown>): unknown[] {
  return Object.entries(keywords)
    .filter(([keyword]) => !VALUE_KEYWORDS.has(keyword))
    .flatMap(([keyword, value]) =>
      NAMED_SCHEMA_KEYWORDS.has(keyword) && isRecord(value)
        ? Object.values(value)
        : [value],
    );
}

/**
 * creates the mapping of one parameter after checking that it is allowed
 * @param schema definition holding the mapping and the type
 * @param path property names leading to the parameter, if only properties do
 * @returns parameter with the header it goes into
 */
function createHeaderParameter(
  schema: Record<string, unknown>,
  path: string[] | undefined,
): HeaderParameter {
  const name = schema[HEADER_KEYWORD];

  if (typeof name !== 'string' || !HEADER_NAME.test(name)) {
    throw new Error(
      `${HEADER_KEYWORD} must be a valid header name: ${JSON.stringify(name)}`,
    );
  }

  if (!path?.length) {
    throw new Error(
      `${HEADER_KEYWORD} "${name}" must be on a parameter reachable through properties only`,
    );
  }

  if (!HEADER_TYPES.has(schema.type)) {
    throw new Error(
      `${HEADER_KEYWORD} "${name}" must be on a string, integer or boolean`,
    );
  }

  return { header: `${REQUEST_HEADERS.PARAMETER_PREFIX}${name}`, path };
}

/**
 * tells an encoded header value from a plain one
 * @param text content of a header
 * @returns whether the content is marked as encoded
 */
function isEncoded(text: string): boolean {
  return (
    text.startsWith(ENCODED_PREFIX) &&
    text.endsWith(ENCODED_SUFFIX) &&
    text.length >= ENCODED_PREFIX.length + ENCODED_SUFFIX.length
  );
}

/**
 * tells objects from other values
 * @param value value of any type
 * @returns whether the value has named properties
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
