/**
 * compilation of the json schemas tools are declared with
 * @module
 */

import { Ajv } from 'ajv';
import { Ajv2020 } from 'ajv/dist/2020.js';

import type { JsonSchema } from '@coremcp/protocol';
import type { ValidateFunction } from 'ajv';

/** keyword mapping a parameter to an http header, which validation ignores */
const HEADER_KEYWORD = 'x-mcp-header';

/** dialect a schema is written in when it declares none */
const DEFAULT_DIALECT = 'https://json-schema.org/draft/2020-12/schema';

/** creates a compiler for each supported dialect */
const COMPILERS: ReadonlyMap<string, () => Ajv | Ajv2020> = new Map([
  [DEFAULT_DIALECT, (): Ajv2020 => new Ajv2020({ keywords: [HEADER_KEYWORD] })],
  [
    'http://json-schema.org/draft-07/schema',
    (): Ajv => new Ajv({ keywords: [HEADER_KEYWORD] }),
  ],
]);

/**
 * compiles a json schema in the dialect it declares
 * @param schema schema of a tool's input or output
 * @returns function validating a value against the schema
 * @throws {Error} when the schema declares a dialect that is not supported
 */
export function compileSchema(schema: JsonSchema): ValidateFunction {
  const { $schema = DEFAULT_DIALECT } = schema as { $schema?: string };
  const createCompiler = COMPILERS.get($schema.replace(/#$/, ''));

  if (!createCompiler) {
    throw new Error(
      `Unsupported JSON Schema dialect: ${$schema}. Use one of: ${[...COMPILERS.keys()].join(', ')}`,
    );
  }

  return createCompiler().compile(schema);
}
