import { META_KEYS } from '@coremcp/protocol';
import { describe, expect, it } from 'vitest';

import { finalizeResult } from '#stateless/result';

import { serverInfo } from './fixtures';

import type {
  CacheHint,
  ClientCapabilities,
  InputRequests,
  JsonRpcResultData,
} from '@coremcp/protocol';

const confirm = {
  method: 'elicitation/create',
  params: {
    mode: 'form',
    message: 'Sure?',
    requestedSchema: { type: 'object', properties: {} },
  },
} as const;
const visit = {
  method: 'elicitation/create',
  params: { mode: 'url', message: 'Sign in', url: 'https://example.com' },
} as const;
const sample = {
  method: 'sampling/createMessage',
  params: { messages: [], maxTokens: 10 },
} as const;
const sampleWithTools = {
  method: 'sampling/createMessage',
  params: { messages: [], maxTokens: 10, tools: [] },
} as const;
const listRoots = { method: 'roots/list' } as const;

const ask = (
  inputRequests: Record<string, object>,
  clientCapabilities: ClientCapabilities,
): JsonRpcResultData =>
  finalizeResult(
    {
      resultType: 'input_required',
      inputRequests: inputRequests as unknown as InputRequests,
    },
    { method: 'tools/call', clientCapabilities, serverInfo },
  );

describe('fn:finalizeResult', () => {
  const cacheHint: CacheHint = { ttlMs: 60_000, cacheScope: 'public' };

  it('should mark a result as complete and name the server', () => {
    expect(
      finalizeResult(
        { content: [], _meta: { trace: 'abc' } },
        { method: 'tools/call', clientCapabilities: {}, serverInfo },
      ),
    ).toEqual({
      resultType: 'complete',
      content: [],
      _meta: { trace: 'abc', [META_KEYS.SERVER_INFO]: serverInfo },
    });
  });

  it('should apply the caching hint of the server to lists', () => {
    expect(
      finalizeResult(
        { tools: [] },
        { method: 'tools/list', clientCapabilities: {}, serverInfo, cacheHint },
      ),
    ).toMatchObject(cacheHint);
  });

  it('should keep the caching hint of a handler', () => {
    expect(
      finalizeResult(
        { tools: [], ttlMs: 5, cacheScope: 'private' },
        { method: 'tools/list', clientCapabilities: {}, serverInfo, cacheHint },
      ),
    ).toMatchObject({ ttlMs: 5, cacheScope: 'private' });
  });

  it('should not cache resource contents unless a handler says so', () => {
    expect(
      finalizeResult(
        { contents: [] },
        {
          method: 'resources/read',
          clientCapabilities: {},
          serverInfo,
          cacheHint,
        },
      ),
    ).toMatchObject({ ttlMs: 0, cacheScope: 'private' });
  });

  it('should pass on a request for input the client can answer', () => {
    const result = ask(
      { confirm, visit, sample, sampleWithTools, listRoots },
      {
        elicitation: { form: {}, url: {} },
        sampling: { tools: {} },
        roots: {},
      },
    );

    expect(result).toMatchObject({ resultType: 'input_required' });
    expect(result).not.toHaveProperty('ttlMs');
  });

  it('should take elicitation without a mode as support for forms', () => {
    expect(ask({ confirm }, { elicitation: {} })).toMatchObject({
      resultType: 'input_required',
    });
  });

  it.each<{
    needs: string;
    inputRequests: Record<string, object>;
    offers: ClientCapabilities;
    missing: ClientCapabilities;
  }>([
    {
      needs: 'forms',
      inputRequests: { confirm },
      offers: {},
      missing: { elicitation: { form: {} } },
    },
    {
      needs: 'forms where only urls are offered',
      inputRequests: { confirm },
      offers: { elicitation: { url: {} } },
      missing: { elicitation: { form: {} } },
    },
    {
      needs: 'urls',
      inputRequests: { visit },
      offers: { elicitation: {} },
      missing: { elicitation: { url: {} } },
    },
    {
      needs: 'sampling',
      inputRequests: { sample },
      offers: {},
      missing: { sampling: {} },
    },
    {
      needs: 'sampling with tools',
      inputRequests: { sampleWithTools },
      offers: { sampling: {} },
      missing: { sampling: { tools: {} } },
    },
    {
      needs: 'roots',
      inputRequests: { listRoots },
      offers: {},
      missing: { roots: {} },
    },
    {
      needs: 'several capabilities',
      inputRequests: { confirm, visit, sample, sampleWithTools, listRoots },
      offers: {},
      missing: {
        elicitation: { form: {}, url: {} },
        sampling: { tools: {} },
        roots: {},
      },
    },
  ])(
    'should tell a client what it lacks when a tool needs $needs',
    ({ inputRequests, offers, missing }) => {
      expect(() => ask(inputRequests, offers)).toThrow(
        expect.objectContaining({
          code: -32_021,
          data: { requiredCapabilities: missing },
        }),
      );
    },
  );

  it('should accept a request for input that only carries state', () => {
    expect(
      finalizeResult(
        { resultType: 'input_required', requestState: 'step-1' },
        { method: 'prompts/get', clientCapabilities: {}, serverInfo },
      ),
    ).toMatchObject({ requestState: 'step-1' });
  });

  it('should reject a request for input that asks for nothing', () => {
    expect(() =>
      finalizeResult(
        { resultType: 'input_required' },
        { method: 'tools/call', clientCapabilities: {}, serverInfo },
      ),
    ).toThrow('needs inputRequests or requestState');
  });

  it('should reject a request for input from other methods', () => {
    expect(() =>
      finalizeResult(
        { resultType: 'input_required', requestState: 'x' },
        { method: 'tools/list', clientCapabilities: {}, serverInfo },
      ),
    ).toThrow('tools/list cannot ask the client for input');
  });
});
