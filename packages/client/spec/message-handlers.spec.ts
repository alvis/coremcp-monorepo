import { describe, expect, it, vi } from 'vitest';

import { createMessageHandlers } from '#message-handlers';

import type { Log } from '@coremcp/core';

import type { MessageHandlerContext } from '#message-handlers';
import type { RequestManager } from '#request-manager';

describe('fn:createMessageHandlers', () => {
  it.each(['ping', 'roots/list'])(
    'should report an answer to %s that cannot be sent',
    async (method) => {
      const log = vi.fn<Log>();
      const { handleRequest } = createMessageHandlers({
        requestManager: {} as Partial<RequestManager> as RequestManager,
        log,
        onRequest: async () => ({ result: {} }),
        send: vi
          .fn<MessageHandlerContext['send']>()
          .mockRejectedValue(new Error('connection closed')),
      });

      await handleRequest({ jsonrpc: '2.0', id: 1, method, params: {} });

      await vi.waitFor(() =>
        expect(log).toHaveBeenCalledWith(
          'warn',
          'failed to answer a request from the server',
          expect.objectContaining({ id: 1 }),
        ),
      );
    },
  );
});
