import { describe, expect, it } from 'vitest';

import { compileSchema } from '#schema';

import type { JsonSchema } from '@coremcp/protocol';

const compile = (schema: object): ReturnType<typeof compileSchema> =>
  compileSchema(schema as JsonSchema);

const point = { type: 'array', prefixItems: [{ type: 'number' }] };

describe('fn:compileSchema', () => {
  it.each([
    ['no declared dialect', {}],
    [
      'draft 2020-12',
      { $schema: 'https://json-schema.org/draft/2020-12/schema' },
    ],
  ])('should follow draft 2020-12 given %s', (_, dialect) => {
    const verify = compile({
      ...dialect,
      type: 'object',
      properties: { point },
    });

    expect(verify({ point: [1] })).toBe(true);
    expect(verify({ point: ['one'] })).toBe(false);
  });

  it('should follow draft-07 when declared', () => {
    const verify = compile({
      $schema: 'http://json-schema.org/draft-07/schema#',
      type: 'object',
      properties: {
        point: {
          type: 'array',
          items: [{ type: 'number' }],
          minItems: 1,
          additionalItems: false,
        },
      },
    });

    expect(verify({ point: [1] })).toBe(true);
    expect(verify({ point: [1, 2] })).toBe(false);
  });

  it('should accept parameters mapped to http headers', () => {
    const verify = compile({
      type: 'object',
      properties: { region: { 'type': 'string', 'x-mcp-header': 'Region' } },
    });

    expect(verify({ region: 'eu' })).toBe(true);
  });

  it('should name the dialect it does not support', () => {
    expect(() =>
      compile({
        $schema: 'http://json-schema.org/draft-04/schema#',
        type: 'object',
      }),
    ).toThrow(
      'Unsupported JSON Schema dialect: http://json-schema.org/draft-04/schema#',
    );
  });
});
