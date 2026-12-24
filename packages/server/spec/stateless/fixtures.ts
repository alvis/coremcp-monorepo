import { JSONRPC_VERSION, META_KEYS } from '@coremcp/protocol';
import { vi } from 'vitest';

import type {
  ClientCapabilities,
  JsonRpcMessage,
  JsonRpcRequestEnvelope,
} from '@coremcp/protocol';

import type { ConnectionContext } from '#types';

/** name and version servers under test go by */
export const serverInfo = { name: 'test-server', version: '1.0.0' };

/** metadata every stateless request needs */
export const requestMeta = {
  [META_KEYS.PROTOCOL_VERSION]: '2026-07-28',
  [META_KEYS.CLIENT_CAPABILITIES]: {} as ClientCapabilities,
};

/**
 * creates a request carrying its own metadata
 * @param method method to call
 * @param params parameters, whose `_meta` is added to the required metadata
 * @param id identifier of the request
 * @returns request ready to be handled
 */
export function createRequest(
  method: string,
  params: Record<string, unknown> = {},
  id: string | number = 1,
): JsonRpcRequestEnvelope {
  return {
    jsonrpc: JSONRPC_VERSION,
    id,
    method,
    params: {
      ...params,
      _meta: { ...requestMeta, ...(params._meta as object) },
    },
  };
}

/**
 * creates a connection recording everything written to it
 * @param overrides parts of the connection context to replace
 * @returns connection context and the messages sent to the client
 */
export function createConnection(overrides: Partial<ConnectionContext> = {}): {
  context: ConnectionContext;
  sent: JsonRpcMessage[];
  disconnect: () => void;
} {
  const sent: JsonRpcMessage[] = [];
  const controller = new AbortController();

  return {
    sent,
    disconnect: () => controller.abort(),
    context: {
      channelId: 'channel-1',
      transport: 'test',
      abortSignal: controller.signal,
      waitUntilClosed: Promise.resolve(),
      write: vi.fn(async (message: JsonRpcMessage) => {
        sent.push(message);
      }),
      ...overrides,
    },
  };
}
