/**
 * streams of change notifications opened by subscriptions/listen
 * @module
 */

import { JSONRPC_VERSION, META_KEYS } from '@coremcp/protocol';

import type {
  JsonRpcMessage,
  RequestId,
  ServerCapabilities,
  SubscriptionFilter,
} from '@coremcp/protocol';

/** lists whose changes clients can listen to */
export type ListName = 'tools' | 'prompts' | 'resources';

/** request opening a stream and the connection it arrived on */
export interface ListenParams {
  /** id of the request, which also identifies its notifications */
  id: RequestId;
  /** notifications the server agreed to send */
  filter: SubscriptionFilter;
  /** aborted when the client cancels the request or disconnects */
  signal: AbortSignal;
  /** aborted when the server ends the stream */
  closing: AbortSignal;
  /** sends a message on the stream */
  write: (message: JsonRpcMessage) => Promise<void>;
}

/** stream that is currently open */
interface Subscription {
  /** notifications the stream carries */
  filter: SubscriptionFilter;
  /** sends a notification on the stream */
  notify: (
    method: `notifications/${string}`,
    params?: Record<string, string>,
  ) => Promise<void>;
}

/** filter field deciding whether a list's changes are sent */
const LIST_FILTERS = {
  tools: 'toolsListChanged',
  prompts: 'promptsListChanged',
  resources: 'resourcesListChanged',
} as const satisfies Record<ListName, keyof SubscriptionFilter>;

/** keeps the open streams and sends each change to those that asked for it */
export class SubscriptionHub {
  #subscriptions = new Set<Subscription>();
  #controller = new AbortController();

  /** aborted when the streams opened from now on have to end */
  public get closing(): AbortSignal {
    return this.#controller.signal;
  }

  /**
   * opens a stream and keeps it open until either side ends it
   * @param params request opening the stream and its connection
   */
  public async listen(params: ListenParams): Promise<void> {
    const { id, filter, signal, closing, write } = params;
    const _meta = { [META_KEYS.SUBSCRIPTION_ID]: id };
    const { promise: ended, resolve: end } = Promise.withResolvers<void>();
    const over = AbortSignal.any([signal, closing]);
    const subscription: Subscription = {
      filter,
      notify: async (method, data) =>
        write({
          jsonrpc: JSONRPC_VERSION,
          method,
          params: { ...data, _meta },
        }),
    };

    // the acknowledgement has to be the first message, so it goes out before
    // any change can reach the subscription
    const acknowledged = write({
      jsonrpc: JSONRPC_VERSION,
      method: 'notifications/subscriptions/acknowledged',
      params: { _meta, notifications: filter },
    });
    this.#subscriptions.add(subscription);
    over.addEventListener('abort', () => end(), { once: true });

    try {
      await acknowledged;

      if (!over.aborted) {
        await ended;
      }
    } finally {
      this.#subscriptions.delete(subscription);
    }
  }

  /**
   * tells interested clients that a list changed
   * @param list list that has new content
   */
  public async notifyListChanged(list: ListName): Promise<void> {
    await this.#publish(
      ({ filter }) => filter[LIST_FILTERS[list]] === true,
      async ({ notify }) => notify(`notifications/${list}/list_changed`),
    );
  }

  /**
   * tells interested clients that a resource changed
   * @param uri resource that has new content
   */
  public async notifyResourceUpdate(uri: string): Promise<void> {
    await this.#publish(
      ({ filter }) => filter.resourceSubscriptions?.includes(uri) ?? false,
      async ({ notify }) => notify('notifications/resources/updated', { uri }),
    );
  }

  /** ends every open stream */
  public close(): void {
    this.#controller.abort();
    this.#controller = new AbortController();
  }

  /**
   * sends a notification on every matching stream, even when one of them fails
   * @param matches picks the streams to send on
   * @param send sends the notification on one stream
   */
  async #publish(
    matches: (subscription: Subscription) => boolean,
    send: (subscription: Subscription) => Promise<void>,
  ): Promise<void> {
    await Promise.allSettled(
      [...this.#subscriptions].filter(matches).map(send),
    );
  }
}

/**
 * keeps the part of a filter the server can honour
 * @param filter notifications the client asked for
 * @param capabilities capabilities of the server
 * @returns notifications the server will send
 */
export function selectSupported(
  filter: SubscriptionFilter,
  capabilities: ServerCapabilities,
): SubscriptionFilter {
  const { tools, prompts, resources } = capabilities;

  return {
    ...(filter.toolsListChanged &&
      tools?.listChanged && { toolsListChanged: true }),
    ...(filter.promptsListChanged &&
      prompts?.listChanged && { promptsListChanged: true }),
    ...(filter.resourcesListChanged &&
      resources?.listChanged && { resourcesListChanged: true }),
    ...(filter.resourceSubscriptions?.length &&
      resources?.subscribe && {
        resourceSubscriptions: filter.resourceSubscriptions,
      }),
  };
}
