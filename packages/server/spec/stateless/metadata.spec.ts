import { META_KEYS } from '@coremcp/protocol';
import { describe, expect, it } from 'vitest';

import { getStatelessRequest, readRequestMetadata } from '#stateless/metadata';

import { createRequest, requestMeta } from './fixtures';

import type { JsonRpcMessage, JsonRpcRequestEnvelope } from '@coremcp/protocol';

describe('fn:getStatelessRequest', () => {
  it('should pick out a request naming its protocol version', () => {
    const request = createRequest('tools/list');

    expect(getStatelessRequest(request)).toBe(request);
  });

  it('should pick out methods that need no session even without metadata', () => {
    const request = {
      jsonrpc: '2.0',
      id: 0,
      method: 'server/discover',
      params: {},
    } as const;

    expect(getStatelessRequest(request)).toBe(request);
  });

  it.each<[string, JsonRpcMessage]>([
    [
      'a session request',
      { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
    ],
    ['a response', { jsonrpc: '2.0', id: 1, result: {} }],
    ['a notification', { jsonrpc: '2.0', method: 'notifications/initialized' }],
  ])('should leave out %s', (_, message) => {
    expect(getStatelessRequest(message)).toBeUndefined();
  });
});

describe('fn:readRequestMetadata', () => {
  it('should read everything a request says about its client', () => {
    const clientInfo = { name: 'client', version: '2.0.0' };
    const request = createRequest('tools/list', {
      _meta: {
        [META_KEYS.CLIENT_CAPABILITIES]: { roots: {} },
        [META_KEYS.CLIENT_INFO]: clientInfo,
        [META_KEYS.LOG_LEVEL]: 'warning',
      },
    });

    expect(readRequestMetadata(request)).toEqual({
      protocolVersion: '2026-07-28',
      clientCapabilities: { roots: {} },
      clientInfo,
      logLevel: 'warning',
    });
  });

  it.each([META_KEYS.PROTOCOL_VERSION, META_KEYS.CLIENT_CAPABILITIES])(
    'should name %s when it is missing',
    (field) => {
      const { [field]: _missing, ...rest } = requestMeta;
      const request = {
        jsonrpc: '2.0',
        id: 1,
        method: 'server/discover',
        params: { _meta: rest },
      } as JsonRpcRequestEnvelope;

      expect(() => readRequestMetadata(request)).toThrow(
        expect.objectContaining({
          code: -32_602,
          message: `Missing required _meta field: ${field}`,
        }),
      );
    },
  );

  it('should list the versions to choose from when it lacks the requested one', () => {
    const request = createRequest('tools/list', {
      _meta: { [META_KEYS.PROTOCOL_VERSION]: '2099-01-01' },
    });

    expect(() => readRequestMetadata(request)).toThrow(
      expect.objectContaining({
        code: -32_022,
        data: {
          supported: expect.arrayContaining(['2026-07-28', '2025-11-25']),
          requested: '2099-01-01',
        },
      }),
    );
  });
});
