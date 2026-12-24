import { describe, expect, it } from 'vitest';

import {
  decodeHeaderValue,
  encodeHeaderValue,
  getHeaderParameters,
  getRequestName,
  readHeaderParameter,
} from '#headers';

import type { JsonSchema } from '#primitives';

const find = (schema: object): ReturnType<typeof getHeaderParameters> =>
  getHeaderParameters({ type: 'object', ...schema } as unknown as JsonSchema);

const region = { 'type': 'string', 'x-mcp-header': 'Region' };

describe('fn:encodeHeaderValue', () => {
  // examples of the specification
  it.each([
    ['plain text', 'us-west1', 'us-west1'],
    ['a number', 42, '42'],
    ['a boolean', false, 'false'],
    ['non-ascii text', 'Hello, 世界', '=?base64?SGVsbG8sIOS4lueVjA==?='],
    ['surrounding spaces', ' padded ', '=?base64?IHBhZGRlZCA=?='],
    ['a line break', 'line1\nline2', '=?base64?bGluZTEKbGluZTI=?='],
    [
      'text that looks encoded',
      '=?base64?literal?=',
      '=?base64?PT9iYXNlNjQ/bGl0ZXJhbD89?=',
    ],
  ])('should write %s', (_, value, header) => {
    expect(encodeHeaderValue(value)).toBe(header);
    expect(decodeHeaderValue(header)).toBe(String(value));
  });
});

describe('fn:decodeHeaderValue', () => {
  it.each([
    ['characters outside ascii', 'caf\u{E9}'],
    ['broken base64', '=?base64?not base64!?='],
    ['base64 without its padding', '=?base64?IHBhZGRlZCA?='],
  ])('should reject %s', (_, header) => {
    expect(decodeHeaderValue(header)).toBeUndefined();
  });

  it('should leave text alone that is only marked on one side', () => {
    expect(decodeHeaderValue('=?base64?=')).toBe('=?base64?=');
  });
});

describe('fn:getRequestName', () => {
  it.each([
    ['tools/call', { name: 'add' }, 'add'],
    ['prompts/get', { name: 'greet' }, 'greet'],
    ['resources/read', { uri: 'test://1' }, 'test://1'],
    ['tools/list', { name: 'add' }, undefined],
    ['tools/call', undefined, undefined],
  ])('should name what %s is about', (method, params, name) => {
    expect(getRequestName(method, params)).toBe(name);
  });
});

describe('fn:getHeaderParameters', () => {
  it('should find parameters at any depth', () => {
    expect(
      find({
        properties: {
          region,
          query: { type: 'string' },
          options: {
            type: 'object',
            properties: {
              retries: { 'type': 'integer', 'x-mcp-header': 'Retries' },
            },
          },
        },
      }),
    ).toEqual([
      { header: 'Mcp-Param-Region', path: ['region'] },
      { header: 'Mcp-Param-Retries', path: ['options', 'retries'] },
    ]);
  });

  it('should not take a parameter or value of that name for a mapping', () => {
    expect(
      find({
        properties: { 'x-mcp-header': { type: 'string' } },
        default: { 'x-mcp-header': 'not a header' },
        additionalProperties: false,
      }),
    ).toEqual([]);
  });

  it.each([
    ['an empty name', { properties: { a: { ...region, 'x-mcp-header': '' } } }],
    [
      'a name with a line break',
      { properties: { a: { ...region, 'x-mcp-header': 'a\nb' } } },
    ],
    [
      'a name that is not text',
      { properties: { a: { ...region, 'x-mcp-header': 1 } } },
    ],
    ['numbers', { properties: { a: { ...region, type: 'number' } } }],
    ['the schema itself', region],
    [
      'items of a list',
      { properties: { a: { type: 'array', items: region } } },
    ],
    ['alternatives', { anyOf: [{ properties: { a: region } }] }],
    ['definitions', { $defs: { a: region } }],
    [
      'names differing only in case',
      { properties: { a: region, b: { ...region, 'x-mcp-header': 'REGION' } } },
    ],
  ])('should reject a mapping with %s', (_, schema) => {
    expect(() => find(schema)).toThrow(/x-mcp-header|more than one/);
  });
});

describe('fn:readHeaderParameter', () => {
  const parameter = { header: 'Mcp-Param-A', path: ['a', 'b'] };

  it.each([
    ['text', { a: { b: 'x' } }, 'x'],
    ['zero', { a: { b: 0 } }, 0],
    ['false', { a: { b: false } }, false],
    ['null as nothing', { a: { b: null } }, undefined],
    ['a missing value as nothing', { a: {} }, undefined],
    ['a missing parent as nothing', {}, undefined],
    ['a parent without properties as nothing', { a: 1 }, undefined],
    ['missing arguments as nothing', undefined, undefined],
  ])('should read %s', (_, toolArguments, value) => {
    expect(readHeaderParameter(parameter, toolArguments)).toBe(value);
  });

  it('should not read inherited properties', () => {
    expect(
      readHeaderParameter({ header: 'x', path: ['constructor', 'name'] }, {}),
    ).toBeUndefined();
  });
});
