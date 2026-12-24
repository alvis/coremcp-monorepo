/**
 * tests for requests without a session over the coremcp stdio server transport
 *
 * talks json-rpc to the server directly, so that the messages on the wire are
 * what is verified.
 * @see https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning
 */

import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

import { META_KEYS } from '@coremcp/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getStdioServerConfig } from '../fixtures/index';
import { TEST_SERVER_INFO } from '../fixtures/test-server';

import type { ChildProcess } from 'node:child_process';

import type { JsonRpcMessage } from '@coremcp/protocol';

const SERVER_META = { [META_KEYS.SERVER_INFO]: TEST_SERVER_INFO };

describe('server-transport-stdio / 18-stateless', () => {
  let server: ChildProcess;
  let received: JsonRpcMessage[];

  const write = (message: object): void => {
    server.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  };

  const request = async (
    id: number,
    method: string,
    params: Record<string, unknown> = {},
  ): Promise<JsonRpcMessage> => {
    write({
      id,
      method,
      params: {
        ...params,
        _meta: {
          [META_KEYS.PROTOCOL_VERSION]: '2026-07-28',
          [META_KEYS.CLIENT_CAPABILITIES]: {},
          ...(params._meta as object),
        },
      },
    });

    return waitFor((message) => message.id === id);
  };

  const waitFor = async (
    matches: (message: JsonRpcMessage) => boolean,
  ): Promise<JsonRpcMessage> =>
    vi.waitFor(
      () => {
        const message = received.find(matches);
        expect(message).toBeDefined();

        return message!;
      },
      { timeout: 10_000 },
    );

  beforeEach(() => {
    const { command, args } = getStdioServerConfig();
    received = [];
    server = spawn(command, args, { stdio: ['pipe', 'pipe', 'ignore'] });
    createInterface({ input: server.stdout! }).on('line', (line) => {
      received.push(JSON.parse(line) as JsonRpcMessage);
    });
  });

  afterEach(() => {
    server.kill('SIGKILL');
  });

  it('should describe itself without a handshake', async () => {
    const response = await request(1, 'server/discover');

    expect(response.result).toMatchObject({
      resultType: 'complete',
      supportedVersions: expect.arrayContaining(['2026-07-28', '2025-11-25']),
      capabilities: { tools: { listChanged: true } },
      ttlMs: 0,
      cacheScope: 'private',
      _meta: SERVER_META,
    });
  });

  it('should call a tool as its first message', async () => {
    const response = await request(1, 'tools/call', {
      name: 'echo',
      arguments: { text: 'hi' },
    });

    expect(response.result).toMatchObject({
      resultType: 'complete',
      content: [{ type: 'text', text: expect.stringContaining('hi') }],
      _meta: SERVER_META,
    });
  });

  it('should offer other versions when it lacks the requested one', async () => {
    const response = await request(1, 'tools/list', {
      _meta: { [META_KEYS.PROTOCOL_VERSION]: '2099-01-01' },
    });

    expect(response.error).toMatchObject({
      code: -32_022,
      data: { requested: '2099-01-01' },
    });
  });

  it('should ask for input and finish once it is given', async () => {
    const _meta = { [META_KEYS.CLIENT_CAPABILITIES]: { elicitation: {} } };
    const question = await request(1, 'tools/call', {
      name: 'trigger-elicitation',
      _meta,
    });

    expect(question.result).toMatchObject({
      resultType: 'input_required',
      inputRequests: { input: { method: 'elicitation/create' } },
    });

    const answer = await request(2, 'tools/call', {
      name: 'trigger-elicitation',
      _meta,
      requestState: question.result!.requestState,
      inputResponses: { input: { action: 'accept', content: { value: 'x' } } },
    });

    expect(answer.result).toMatchObject({
      resultType: 'complete',
      content: [{ text: expect.stringContaining('"value":"x"') }],
    });
  });

  it('should name the capability a client lacks', async () => {
    const response = await request(1, 'tools/call', {
      name: 'trigger-sampling',
    });

    expect(response.error).toMatchObject({
      code: -32_021,
      data: { requiredCapabilities: { sampling: {} } },
    });
  });

  it('should publish changes on a stream until it is cancelled', async () => {
    void request(1, 'subscriptions/listen', {
      notifications: { toolsListChanged: true },
    }).catch(() => undefined);
    await waitFor(
      ({ method }) => method === 'notifications/subscriptions/acknowledged',
    );

    await request(2, 'tools/call', { name: 'trigger-list-changed' });
    write({ method: 'notifications/cancelled', params: { requestId: 1 } });
    await request(3, 'tools/call', { name: 'trigger-list-changed' });

    expect(
      received.filter(
        ({ method }) => method === 'notifications/tools/list_changed',
      ),
    ).toEqual([
      {
        jsonrpc: '2.0',
        method: 'notifications/tools/list_changed',
        params: { _meta: { [META_KEYS.SUBSCRIPTION_ID]: 1 } },
      },
    ]);
  });

  it('should end its streams with a response when it is told to stop', async () => {
    const response = request(1, 'subscriptions/listen', {
      notifications: { toolsListChanged: true },
    });
    await waitFor(
      ({ method }) => method === 'notifications/subscriptions/acknowledged',
    );

    server.kill('SIGTERM');

    expect((await response).result).toMatchObject({
      resultType: 'complete',
      _meta: { [META_KEYS.SUBSCRIPTION_ID]: 1 },
    });
  });

  it('should still serve a client that opens a session', async () => {
    await request(1, 'server/discover');
    write({
      id: 2,
      method: 'initialize',
      params: {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'client', version: '1.0.0' },
      },
    });
    const { result } = await waitFor(({ id }) => id === 2);

    expect(result).toMatchObject({ protocolVersion: '2025-11-25' });
    expect(result).not.toHaveProperty('resultType');
  });
});
