import { JsonRpcError } from '@coremcp/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthorizationRequiredError } from '#connector/error';
import {
  MAX_REFUSALS,
  MAX_REOPEN_DELAY,
  REOPEN_DELAY,
  STABLE_AFTER,
  SubscriptionStream,
} from '#stateless/subscription';

import type { McpServerNotification, RequestId } from '@coremcp/protocol';

import type { SubscriptionContext } from '#stateless/subscription';

const tools = { toolsListChanged: true };
const prompts = { promptsListChanged: true };

/**
 * creates a stream together with a server that is driven by the test
 * @returns stream, spies and a function to acknowledge a listen request
 */
const setup = () => {
  const requests: Array<PromiseWithResolvers<unknown>> = [];
  const context = {
    listen: vi.fn<SubscriptionContext['listen']>(() => {
      const request = Promise.withResolvers<unknown>();
      requests.push(request);

      return { id: requests.length, result: request.promise };
    }),
    cancel: vi.fn<SubscriptionContext['cancel']>().mockResolvedValue(undefined),
    onReopen: vi.fn<SubscriptionContext['onReopen']>(),
    log: vi.fn(),
  };
  const stream = new SubscriptionStream(context);

  return { context, stream, requests };
};

/**
 * creates a notification that belongs to a listen request
 * @param method notification method name
 * @param id identifies the listen request
 * @param details parameters beyond the metadata
 * @returns notification as received from the server
 */
const notify = (
  method: string,
  id: RequestId,
  details: Record<string, unknown> = {},
): McpServerNotification =>
  ({
    method,
    params: {
      ...details,
      _meta: { 'io.modelcontextprotocol/subscriptionId': id },
    },
  }) as unknown as McpServerNotification;

/**
 * creates the first notification on a stream
 * @param id identifies the listen request
 * @param notifications notifications the server agrees to send
 * @returns acknowledgement as received from the server
 */
const acknowledge = (id: RequestId, notifications = {}) =>
  notify('notifications/subscriptions/acknowledged', id, { notifications });

describe('cl:SubscriptionStream', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /**
   * creates a stream that is already open for changes of the tool list
   * @returns the same as a new setup
   */
  const setupOpen = async () => {
    const context = setup();
    const opened = context.stream.update(() => tools);
    await vi.advanceTimersByTimeAsync(0);
    context.stream.receive(acknowledge(1, tools));
    await opened;

    return context;
  };

  describe('mt:update', () => {
    it('should resolve with what the server agreed to send', async () => {
      const { context, stream } = setup();

      const opened = stream.update(() => ({ ...tools, ...prompts }));
      await vi.advanceTimersByTimeAsync(0);
      stream.receive(acknowledge(1, tools));

      expect(await opened).toEqual(tools);
      expect(context.listen).toHaveBeenCalledWith({ ...tools, ...prompts });
    });

    it('should end the previous stream only after the new one is up', async () => {
      const { context, stream } = await setupOpen();

      const replaced = stream.update((filter) => ({ ...filter, ...prompts }));
      await vi.advanceTimersByTimeAsync(0);

      expect(context.listen).toHaveBeenLastCalledWith({ ...tools, ...prompts });
      expect(context.cancel).not.toHaveBeenCalled();

      stream.receive(acknowledge(2));
      await replaced;

      expect(context.cancel).toHaveBeenCalledExactlyOnceWith(1);
    });

    it('should open no stream when nothing is wanted', async () => {
      const { context, stream } = await setupOpen();

      const accepted = await stream.update(() => ({
        toolsListChanged: false,
        resourceSubscriptions: [],
      }));

      expect(accepted).toEqual({});
      expect(context.listen).toHaveBeenCalledOnce();
      expect(context.cancel).toHaveBeenCalledExactlyOnceWith(1);
    });

    it('should keep the previous stream when the server refuses a new one', async () => {
      const { context, stream, requests } = await setupOpen();

      const refused = expect(stream.update(() => prompts)).rejects.toThrow(
        'too many',
      );
      await vi.advanceTimersByTimeAsync(0);
      requests[1]!.reject(new Error('too many'));
      await refused;

      expect(context.cancel).not.toHaveBeenCalled();
      expect(
        stream.receive(notify('notifications/tools/list_changed', 1)),
      ).toBe(false);
    });

    it('should apply changes in the order they were asked for', async () => {
      const { context, stream } = setup();

      const updates = Promise.all([
        stream.update(() => tools),
        stream.update((filter) => ({ ...filter, ...prompts })),
      ]);
      await vi.advanceTimersByTimeAsync(0);
      stream.receive(acknowledge(1));
      await vi.advanceTimersByTimeAsync(0);
      stream.receive(acknowledge(2));
      await updates;

      expect(context.listen.mock.calls).toEqual([
        [tools],
        [{ ...tools, ...prompts }],
      ]);
    });
  });

  describe('mt:receive', () => {
    it('should leave notifications outside of any stream to others', () => {
      const { stream } = setup();

      expect(
        stream.receive({ method: 'notifications/tools/list_changed' }),
      ).toBe(false);
    });

    it('should leave notifications of the open stream to others', async () => {
      const { stream } = await setupOpen();

      expect(
        stream.receive(notify('notifications/tools/list_changed', 1)),
      ).toBe(false);
    });

    it('should drop notifications of a stream already given up', async () => {
      const { stream } = await setupOpen();
      await stream.update(() => ({}));

      expect(
        stream.receive(notify('notifications/tools/list_changed', 1)),
      ).toBe(true);
    });

    it('should leave the cancellation of other requests to others', () => {
      const { stream } = setup();

      expect(
        stream.receive({
          method: 'notifications/cancelled',
          params: { requestId: 7 },
        }),
      ).toBe(false);
    });
  });

  describe('mt:resume', () => {
    it('should wait for the user to authorize before reopening', async () => {
      const { context, stream, requests } = await setupOpen();

      requests[0]!.reject(new AuthorizationRequiredError('expired'));
      await vi.advanceTimersByTimeAsync(MAX_REOPEN_DELAY);
      expect(context.listen).toHaveBeenCalledOnce();

      void stream.resume();
      await vi.advanceTimersByTimeAsync(0);
      stream.receive(acknowledge(2, tools));
      await vi.advanceTimersByTimeAsync(0);

      expect(context.listen).toHaveBeenCalledTimes(2);
      expect(context.onReopen).toHaveBeenCalledExactlyOnceWith(tools);
    });

    it('should remember a change that needs authorization', async () => {
      const { context, stream, requests } = await setupOpen();
      const refused = expect(stream.update(() => prompts)).rejects.toThrow(
        AuthorizationRequiredError,
      );
      await vi.advanceTimersByTimeAsync(0);
      requests[1]!.reject(new AuthorizationRequiredError('more scopes'));
      await refused;

      void stream.resume();
      await vi.advanceTimersByTimeAsync(0);
      stream.receive(acknowledge(3, prompts));
      await vi.advanceTimersByTimeAsync(0);

      expect(context.listen).toHaveBeenLastCalledWith(prompts);
      expect(context.cancel).toHaveBeenCalledExactlyOnceWith(1);
    });

    it('should reopen when the user authorizes before the request fails', async () => {
      const { context, stream, requests } = setup();
      const refused = expect(stream.update(() => tools)).rejects.toThrow(
        AuthorizationRequiredError,
      );
      await vi.advanceTimersByTimeAsync(0);

      void stream.resume();
      requests[0]!.reject(new AuthorizationRequiredError('sign in'));
      await refused;
      await vi.advanceTimersByTimeAsync(0);

      expect(context.listen).toHaveBeenCalledTimes(2);
    });

    it('should open the stream however often it was wanted before the user authorized', async () => {
      const { context, stream, requests } = setup();

      for (const [index, uri] of ['a', 'b', 'c', 'd'].entries()) {
        const refused = expect(
          stream.update(() => ({ resourceSubscriptions: [uri] })),
        ).rejects.toThrow('sign in');
        await vi.advanceTimersByTimeAsync(0);
        requests[index]!.reject(new AuthorizationRequiredError('sign in'));
        await refused;
      }

      void stream.resume();
      await vi.advanceTimersByTimeAsync(0);

      expect(context.listen).toHaveBeenCalledTimes(5);
      expect(context.listen).toHaveBeenLastCalledWith({
        resourceSubscriptions: ['d'],
      });
    });

    it('should stop asking when authorizing does not help', async () => {
      const { context, stream } = setup();
      context.listen.mockImplementation(() => ({
        id: context.listen.mock.calls.length,
        result: (async () => {
          void stream.resume(); // the user signs in right away
          throw new AuthorizationRequiredError('insufficient scope');
        })(),
      }));

      await expect(stream.update(() => tools)).rejects.toThrow(
        'insufficient scope',
      );
      await vi.advanceTimersByTimeAsync(MAX_REOPEN_DELAY);
      await stream.resume();

      expect(context.listen).toHaveBeenCalledTimes(1 + MAX_REFUSALS);
      expect(context.log).toHaveBeenCalledExactlyOnceWith(
        'warn',
        expect.stringContaining('despite authorization'),
      );
    });

    it('should leave a stream alone that waits for nothing', async () => {
      const { context, stream } = await setupOpen();

      await stream.resume();

      expect(context.listen).toHaveBeenCalledOnce();
    });
  });

  describe('reopening', () => {
    it.each([
      [
        'ends the stream',
        ({ requests }: ReturnType<typeof setup>) => {
          requests[0]!.resolve({});
        },
      ],
      [
        'drops the connection',
        ({ requests }: ReturnType<typeof setup>) => {
          requests[0]!.reject(new Error('socket closed'));
        },
      ],
      [
        'cancels the stream',
        ({ stream }: ReturnType<typeof setup>) => {
          stream.receive({
            method: 'notifications/cancelled',
            params: { requestId: 1 },
          });
        },
      ],
    ])('should open a new stream when the server %s', async (_, lose) => {
      const context = await setupOpen();
      const { listen, onReopen } = context.context;

      lose(context);
      await vi.advanceTimersByTimeAsync(REOPEN_DELAY - 1);
      expect(listen).toHaveBeenCalledOnce();

      await vi.advanceTimersByTimeAsync(1);
      expect(listen).toHaveBeenCalledTimes(2);
      expect(onReopen).not.toHaveBeenCalled();

      context.stream.receive(acknowledge(2));
      await vi.advanceTimersByTimeAsync(0);
      expect(onReopen).toHaveBeenCalledExactlyOnceWith(tools);
    });

    it('should wait longer after every failed attempt', async () => {
      const { context, requests } = await setupOpen();

      requests[0]!.reject(new Error('socket closed'));
      await vi.advanceTimersByTimeAsync(REOPEN_DELAY);
      requests[1]!.reject(new Error('still down'));
      await vi.advanceTimersByTimeAsync(REOPEN_DELAY);
      expect(context.listen).toHaveBeenCalledTimes(2);

      await vi.advanceTimersByTimeAsync(REOPEN_DELAY);
      expect(context.listen).toHaveBeenCalledTimes(3);
    });

    it('should wait longer for a server that ends every stream it opens', async () => {
      const { context, stream, requests } = await setupOpen();

      requests[0]!.resolve({});
      await vi.advanceTimersByTimeAsync(REOPEN_DELAY);
      stream.receive(acknowledge(2));
      await vi.advanceTimersByTimeAsync(0);
      requests[1]!.resolve({});
      await vi.advanceTimersByTimeAsync(REOPEN_DELAY);
      expect(context.listen).toHaveBeenCalledTimes(2);

      await vi.advanceTimersByTimeAsync(REOPEN_DELAY);
      expect(context.listen).toHaveBeenCalledTimes(3);
    });

    it('should start over with short pauses once a stream has lasted', async () => {
      const { context, stream, requests } = await setupOpen();

      requests[0]!.resolve({});
      await vi.advanceTimersByTimeAsync(REOPEN_DELAY);
      stream.receive(acknowledge(2));
      await vi.advanceTimersByTimeAsync(STABLE_AFTER);
      requests[1]!.resolve({});
      await vi.advanceTimersByTimeAsync(REOPEN_DELAY);

      expect(context.listen).toHaveBeenCalledTimes(3);
    });

    it('should never wait longer than the maximum', async () => {
      const { context, requests } = await setupOpen();
      const attempts = 10;

      for (let attempt = 0; attempt < attempts; attempt++) {
        requests[attempt]!.reject(new Error('down'));
        await vi.advanceTimersByTimeAsync(MAX_REOPEN_DELAY);
      }

      expect(context.listen).toHaveBeenCalledTimes(attempts + 1);
    });

    it('should not ask again when the server refuses', async () => {
      const { context, requests } = await setupOpen();

      requests[0]!.reject(new JsonRpcError({ code: -32_601, message: 'no' }));
      await vi.advanceTimersByTimeAsync(MAX_REOPEN_DELAY);

      expect(context.listen).toHaveBeenCalledOnce();
      expect(context.log).toHaveBeenCalledWith(
        'warn',
        expect.stringContaining('refuses'),
        expect.anything(),
      );
    });

    it('should reopen the lost stream when a change fails meanwhile', async () => {
      const { context, stream, requests } = await setupOpen();

      requests[0]!.reject(new Error('socket closed'));
      const failed = expect(stream.update(() => prompts)).rejects.toThrow(
        'still down',
      );
      await vi.advanceTimersByTimeAsync(0);
      requests[1]!.reject(new Error('still down'));
      await failed;
      await vi.advanceTimersByTimeAsync(MAX_REOPEN_DELAY);

      expect(context.listen).toHaveBeenLastCalledWith(tools);
    });
  });

  describe('mt:close', () => {
    it('should not reopen a stream afterwards', async () => {
      const { context, stream, requests } = await setupOpen();

      requests[0]!.reject(new Error('socket closed'));
      await vi.advanceTimersByTimeAsync(0);
      stream.close();
      await vi.advanceTimersByTimeAsync(MAX_REOPEN_DELAY);

      expect(context.listen).toHaveBeenCalledOnce();
    });

    it('should reject a change still waiting for the server', async () => {
      const { stream } = setup();

      const pending = expect(stream.update(() => tools)).rejects.toThrow(
        'Connection closed',
      );
      await vi.advanceTimersByTimeAsync(0);
      stream.close();

      await pending;
    });
  });
});
