import { JsonRpcError, MCP_ERROR_CODES } from '@coremcp/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthorizationRequiredError } from '#connector/error';
import { negotiateConnection } from '#stateless/negotiation';

import { testInitializeResult } from '../fixtures/test-data';

import type { NegotiationContext } from '#stateless/negotiation';

const TIMEOUT = 5000;

const statelessServer = {
  ...testInitializeResult,
  protocolVersion: '2026-07-28',
};

/**
 * creates a context for a server that supports both ways to connect
 * @param overrides behavior that differs from such a server
 * @returns context with spies for both ways to connect
 */
const createContext = (overrides: Partial<NegotiationContext> = {}) => ({
  mode: 'auto' as const,
  timeout: TIMEOUT,
  signal: new AbortController().signal,
  discover: vi
    .fn<NegotiationContext['discover']>()
    .mockResolvedValue(statelessServer),
  initialize: vi
    .fn<NegotiationContext['initialize']>()
    .mockResolvedValue(testInitializeResult),
  ...overrides,
});

/**
 * creates the error of a server that refuses the requested version
 * @param supported versions the server offers instead
 * @returns error as received by the client
 */
const createVersionError = (supported: string[]): JsonRpcError =>
  new JsonRpcError({
    code: MCP_ERROR_CODES.UNSUPPORTED_PROTOCOL_VERSION,
    message: 'Unsupported protocol version',
    data: { supported },
  });

describe('fn:negotiateConnection', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should go without a session when the server answers discovery', async () => {
    const context = createContext();

    const connection = await negotiateConnection(context);

    expect(connection).toEqual({ server: statelessServer, isStateless: true });
    expect(context.initialize).not.toHaveBeenCalled();
  });

  it('should open a session without discovery when asked to', async () => {
    const context = createContext({ mode: 'session' });

    const connection = await negotiateConnection(context);

    expect(connection).toEqual({
      server: testInitializeResult,
      isStateless: false,
    });
    expect(context.discover).not.toHaveBeenCalled();
  });

  it.each([
    ['unknown method', new JsonRpcError({ code: -32_601, message: 'unknown' })],
    ['bad parameters', new JsonRpcError({ code: -32_602, message: 'invalid' })],
    ['a transport error', new Error('HTTP 400')],
    ['an older version', createVersionError(['2025-11-25'])],
  ])(
    'should open a session when discovery fails with %s',
    async (_, failure) => {
      const context = createContext({
        discover: vi.fn().mockRejectedValue(failure),
      });

      const connection = await negotiateConnection(context);

      expect(connection.isStateless).toBe(false);
    },
  );

  it('should not open a session when the server only knows newer versions', async () => {
    const failure = createVersionError(['2027-01-01']);
    const context = createContext({
      discover: vi.fn().mockRejectedValue(failure),
    });

    await expect(negotiateConnection(context)).rejects.toBe(failure);
    expect(context.initialize).not.toHaveBeenCalled();
  });

  it('should not open a session when the user has to authorize first', async () => {
    const failure = new AuthorizationRequiredError('authorize first');
    const context = createContext({
      discover: vi.fn().mockRejectedValue(failure),
    });

    await expect(negotiateConnection(context)).rejects.toBe(failure);
    expect(context.initialize).not.toHaveBeenCalled();
  });

  it('should not open a session when only stateless requests are allowed', async () => {
    const context = createContext({
      mode: 'stateless',
      discover: vi.fn().mockRejectedValue(new Error('unknown method')),
    });

    await expect(negotiateConnection(context)).rejects.toThrow(
      'unknown method',
    );
    expect(context.initialize).not.toHaveBeenCalled();
  });

  it('should open a session when the server ignores discovery', async () => {
    const context = createContext({
      discover: vi.fn(async () => new Promise<never>(() => undefined)),
    });

    const pending = negotiateConnection(context);
    await vi.advanceTimersByTimeAsync(TIMEOUT);

    expect((await pending).isStateless).toBe(false);
  });

  it('should use a late answer when the server refuses a session', async () => {
    const discovery = Promise.withResolvers<typeof statelessServer>();
    const context = createContext({
      discover: vi.fn(async () => discovery.promise),
      initialize: vi.fn(async () => {
        discovery.resolve(statelessServer);
        await discovery.promise;
        throw new Error('unknown method');
      }),
    });

    const pending = negotiateConnection(context);
    await vi.advanceTimersByTimeAsync(TIMEOUT);

    expect(await pending).toEqual({
      server: statelessServer,
      isStateless: true,
    });
  });

  it('should report why the session was refused without a late answer', async () => {
    const context = createContext({
      discover: vi.fn().mockRejectedValue(new Error('unknown method')),
      initialize: vi.fn().mockRejectedValue(new Error('not allowed')),
    });

    await expect(negotiateConnection(context)).rejects.toThrow('not allowed');
  });

  it('should stop once the connection is given up', async () => {
    const closing = new AbortController();
    const context = createContext({
      signal: closing.signal,
      discover: vi.fn(async () => {
        closing.abort(new Error('disconnected'));
        throw new Error('request cancelled');
      }),
    });

    await expect(negotiateConnection(context)).rejects.toThrow('disconnected');
    expect(context.initialize).not.toHaveBeenCalled();
  });
});
