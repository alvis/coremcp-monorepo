import { describe, expect, it } from 'vitest';

import {
  LATEST_PROTOCOL_VERSION,
  META_KEYS,
  SESSION_PROTOCOL_VERSIONS,
  SUPPORTED_PROTOCOL_VERSIONS,
} from '#constants';
import { getVersionedValidators } from '#validations';

import type { JsonRpcMessage, JsonRpcResultData } from '#jsonrpc';

const _meta = {
  [META_KEYS.PROTOCOL_VERSION]: '2026-07-28',
  [META_KEYS.CLIENT_CAPABILITIES]: {},
};
const cacheHint = { ttlMs: 0, cacheScope: 'private' };

const validators = await getVersionedValidators('2026-07-28');

const request = (
  method: string,
  params: Record<string, unknown> = {},
): JsonRpcMessage => ({
  jsonrpc: '2.0',
  id: 1,
  method,
  params: { _meta, ...params },
});

const reply = (result: JsonRpcResultData): JsonRpcMessage => ({
  jsonrpc: '2.0',
  id: 1,
  result,
});

describe('ct:SUPPORTED_PROTOCOL_VERSIONS', () => {
  it('should list the stateless version ahead of the session versions', () => {
    expect(SUPPORTED_PROTOCOL_VERSIONS).toEqual([
      '2026-07-28',
      ...SESSION_PROTOCOL_VERSIONS,
    ]);
    expect(LATEST_PROTOCOL_VERSION).toBe('2026-07-28');
  });
});

describe('fn:getVersionedValidators', () => {
  it('should create the validators of a version only once', async () => {
    expect(await getVersionedValidators('2026-07-28')).toBe(validators);
  });

  it('should read an unknown version as the newest session version', async () => {
    expect(await getVersionedValidators('1900-01-01')).toBe(
      await getVersionedValidators('2025-11-25'),
    );
  });

  describe('2026-07-28 requests', () => {
    it.each([
      ['server/discover', {}],
      ['tools/list', {}],
      ['tools/list', { cursor: 'next' }],
      ['tools/call', { name: 'echo', arguments: { text: 'hi' } }],
      [
        'tools/call',
        {
          name: 'echo',
          inputResponses: { name: { action: 'accept', content: { a: 'b' } } },
          requestState: 'opaque',
        },
      ],
      ['prompts/list', {}],
      ['prompts/get', { name: 'greeting' }],
      ['resources/list', {}],
      ['resources/templates/list', {}],
      ['resources/read', { uri: 'file:///a.txt' }],
      [
        'completion/complete',
        {
          ref: { type: 'ref/prompt', name: 'greeting' },
          argument: { name: 'who', value: 'a' },
        },
      ],
      [
        'subscriptions/listen',
        {
          notifications: {
            toolsListChanged: true,
            resourceSubscriptions: ['file:///a.txt'],
          },
        },
      ],
    ])('should accept %s with %j', (method, params) => {
      const message = request(method, params);

      expect(validators.requests[method]!(message)).toBe(message);
    });

    it('should reject a request without its protocol version', () => {
      const message = request('tools/list', {
        _meta: { [META_KEYS.CLIENT_CAPABILITIES]: {} },
      });

      expect(() => validators.requests['tools/list'](message)).toThrow(
        /protocolVersion/,
      );
    });

    it('should reject a request without the client capabilities', () => {
      const message = request('tools/list', {
        _meta: { [META_KEYS.PROTOCOL_VERSION]: '2026-07-28' },
      });

      expect(() => validators.requests['tools/list'](message)).toThrow(
        /clientCapabilities/,
      );
    });

    it.each([
      'initialize',
      'ping',
      'logging/setLevel',
      'resources/subscribe',
      'resources/unsubscribe',
      'tasks/get',
      'tasks/list',
    ])('should reject %s, which this version removed', (method) => {
      expect(() => validators.requests[method]!(request(method))).toThrow(
        "isn't supported in v2026-07-28",
      );
    });
  });

  describe('2026-07-28 results', () => {
    const complete = { resultType: 'complete' };

    it('should accept a discovery result', () => {
      const message = reply({
        ...complete,
        ...cacheHint,
        supportedVersions: ['2026-07-28'],
        capabilities: { tools: {} },
      });

      expect(validators.results['server/discover'](message)).toBe(message);
    });

    it('should reject a list without caching hints', () => {
      expect(() =>
        validators.results['tools/list'](reply({ ...complete, tools: [] })),
      ).toThrow(/cacheScope/);
    });

    it('should reject a result without its type', () => {
      expect(() =>
        validators.results['tools/call'](reply({ content: [] })),
      ).toThrow(/resultType/);
    });

    it('should accept any json as structured content', () => {
      const message = reply({
        ...complete,
        content: [],
        structuredContent: [1, 'two'],
      });

      expect(validators.results['tools/call'](message)).toBe(message);
    });

    it.each(['tools/call', 'prompts/get', 'resources/read'])(
      'should accept a request for input from %s',
      (method) => {
        const message = reply({
          resultType: 'input_required',
          inputRequests: {
            name: {
              method: 'elicitation/create',
              params: {
                message: 'Your name?',
                requestedSchema: {
                  type: 'object',
                  properties: { name: { type: 'string' } },
                },
              },
            },
          },
          requestState: 'opaque',
        });

        expect(validators.results[method]!(message)).toBe(message);
      },
    );

    it('should reject a request for input the schema does not know', () => {
      const message = reply({
        resultType: 'input_required',
        inputRequests: { name: { method: 'tools/call', params: {} } },
      });

      expect(() => validators.results['tools/call'](message)).toThrow(
        /InputRequiredResult/,
      );
    });
  });

  describe('2026-07-28 notifications', () => {
    it('should accept the acknowledgement of a subscription', () => {
      const message = {
        jsonrpc: '2.0',
        method: 'notifications/subscriptions/acknowledged',
        params: {
          _meta: { [META_KEYS.SUBSCRIPTION_ID]: 1 },
          notifications: { toolsListChanged: true },
        },
      } as const;

      expect(
        validators.notifications['notifications/subscriptions/acknowledged'](
          message,
        ),
      ).toBe(message);
    });

    it('should reject notifications this version removed', () => {
      expect(() =>
        validators.notifications['notifications/initialized']({
          jsonrpc: '2.0',
          method: 'notifications/initialized',
        }),
      ).toThrow("isn't supported in v2026-07-28");
    });
  });

  it('should not offer 2026-07-28 methods in earlier versions', async () => {
    for (const version of SESSION_PROTOCOL_VERSIONS) {
      const { requests } = await getVersionedValidators(version);

      expect(() =>
        requests['server/discover'](request('server/discover')),
      ).toThrow(`isn't supported in v${version}`);
    }
  });
});
