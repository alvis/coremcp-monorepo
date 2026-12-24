/**
 * tests for requests without a session over the coremcp HTTP server transport
 *
 * talks http to the server directly, so that the headers and messages on the
 * wire are what is verified.
 * @see https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http
 */

import { META_KEYS } from '@coremcp/protocol';
import { describe, expect } from 'vitest';

import { serverHttpTest } from '../fixtures/http-test-fixtures';

import type { JsonRpcMessage } from '@coremcp/protocol';

/** messages of a response along with its status */
interface Exchange {
  status: number;
  messages: JsonRpcMessage[];
}

const post = async (
  endpoint: string,
  method: string,
  options: {
    params?: Record<string, unknown>;
    headers?: Record<string, string>;
  } = {},
): Promise<Exchange> => {
  const { params = {}, headers = {} } = options;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'accept': 'application/json, text/event-stream',
      'content-type': 'application/json',
      'mcp-protocol-version': '2026-07-28',
      'mcp-method': method,
      ...(typeof params.name === 'string' && { 'mcp-name': params.name }),
      ...headers,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method,
      params: {
        ...params,
        _meta: {
          [META_KEYS.PROTOCOL_VERSION]: '2026-07-28',
          [META_KEYS.CLIENT_CAPABILITIES]: { elicitation: {} },
          ...(params._meta as object),
        },
      },
    }),
  });
  const body = await response.text();

  return {
    status: response.status,
    messages: response.headers.get('content-type')?.includes('event-stream')
      ? body
          .split('\n\n')
          .filter((event) => event.startsWith('data: '))
          .map((event) => JSON.parse(event.slice('data: '.length)))
      : [JSON.parse(body)],
  };
};

describe('server-transport-http / 18-stateless', () => {
  serverHttpTest(
    'should describe itself without a handshake',
    async ({ mcpEndpoint }) => {
      const { status, messages } = await post(mcpEndpoint, 'server/discover');

      expect(status).toBe(200);
      expect(messages).toMatchObject([
        { id: 1, result: { resultType: 'complete' } },
      ]);
    },
  );

  serverHttpTest(
    'should stream progress ahead of the response',
    async ({ mcpEndpoint }) => {
      const { messages } = await post(mcpEndpoint, 'tools/call', {
        params: {
          name: 'slow-operation',
          arguments: { duration: 0.1 },
          _meta: { progressToken: 'p' },
        },
      });

      expect(messages.length).toBeGreaterThan(1);
      expect(messages[0]).toMatchObject({
        method: 'notifications/progress',
        params: { progressToken: 'p' },
      });
      expect(messages.at(-1)).toMatchObject({
        id: 1,
        result: { resultType: 'complete' },
      });
    },
  );

  serverHttpTest(
    'should ask for input and finish once it is given',
    async ({ mcpEndpoint }) => {
      const question = await post(mcpEndpoint, 'tools/call', {
        params: {
          name: 'trigger-elicitation',
        },
      });
      const { requestState } = question.messages[0]!.result!;
      const answer = await post(mcpEndpoint, 'tools/call', {
        params: {
          name: 'trigger-elicitation',
          requestState,
          inputResponses: {
            input: { action: 'accept', content: { value: 'x' } },
          },
        },
      });

      expect(question.messages).toMatchObject([
        { result: { resultType: 'input_required' } },
      ]);
      expect(answer.messages).toMatchObject([
        { result: { resultType: 'complete' } },
      ]);
    },
  );

  serverHttpTest(
    'should refuse headers that contradict the body',
    async ({ mcpEndpoint }) => {
      const { status, messages } = await post(mcpEndpoint, 'tools/call', {
        params: { name: 'echo', arguments: { text: 'hi' } },
        headers: { 'mcp-name': 'add' },
      });

      expect(status).toBe(400);
      expect(messages).toMatchObject([{ id: 1, error: { code: -32_020 } }]);
    },
  );

  serverHttpTest(
    'should answer an unknown method with 404',
    async ({ mcpEndpoint }) => {
      const { status, messages } = await post(mcpEndpoint, 'ping');

      expect(status).toBe(404);
      expect(messages).toMatchObject([{ error: { code: -32_601 } }]);
    },
  );
});
