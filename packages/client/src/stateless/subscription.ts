/**
 * stream of change notifications, kept open for as long as it is wanted
 * @module
 * @see https://modelcontextprotocol.io/specification/2026-07-28/basic/patterns/subscriptions
 */

import { jsonifyError } from '@coremcp/core';
import { JsonRpcError, META_KEYS } from '@coremcp/protocol';

import { AuthorizationRequiredError } from '#connector/error';

import type { Log } from '@coremcp/core';
import type {
  McpServerNotification,
  RequestId,
  SubscriptionFilter,
} from '@coremcp/protocol';

/** milliseconds before the first attempt to reopen a lost stream */
export const REOPEN_DELAY = 1000;

/** longest pause between attempts to reopen a lost stream, in milliseconds */
export const MAX_REOPEN_DELAY = 30_000;

/** milliseconds a stream has to last for the pauses to start over */
export const STABLE_AFTER = 10_000;

/** times a server may refuse a stream right after an authorization before the client gives up */
export const MAX_REFUSALS = 3;

/** request in flight */
export interface PendingExchange<T> {
  /** id the request was sent with */
  id: RequestId;
  /** settles with the answer to the request */
  result: Promise<T>;
}

/** what keeping a stream open depends on */
export interface SubscriptionContext {
  /** asks the server for a stream carrying the given notifications */
  listen: (filter: SubscriptionFilter) => PendingExchange<unknown>;
  /** ends a stream that is no longer needed */
  cancel: (id: RequestId) => Promise<void>;
  /** called after a lost stream is back, since changes may have been missed */
  onReopen: (filter: SubscriptionFilter) => void;
  /** optional logger for debugging */
  log?: Log;
}

/** stream opened by one listen request */
interface Stream {
  /** id of the listen request, which every notification on it repeats */
  id: RequestId;
  /** settles with the notifications the server agreed to send */
  acknowledged: PromiseWithResolvers<SubscriptionFilter>;
}

/** parts of a notification that tell which stream it concerns */
interface StreamNotification {
  method: string;
  params?: {
    _meta?: Record<string, unknown>;
    notifications?: SubscriptionFilter;
    requestId?: RequestId;
  };
}

/**
 * keeps one stream open that carries everything the client wants to hear about
 *
 * a stream can't be changed once open, so a new one replaces it whenever the
 * wanted notifications change. the old one ends only after the new one is up.
 */
export class SubscriptionStream {
  readonly #context: SubscriptionContext;
  /** streams that may deliver notifications, two while one replaces the other */
  readonly #streams = new Map<RequestId, Stream>();
  /** notifications wanted right now */
  #filter: SubscriptionFilter = {};
  /** stream in use, once acknowledged */
  #current?: Stream;
  /** settles when every change asked for so far has been applied */
  #changes: Promise<unknown> = Promise.resolve();
  /** attempts to reopen a lost stream since one last stayed open */
  #attempts = 0;
  /** time the stream in use was opened */
  #openedAt = 0;
  #reopenTimer?: ReturnType<typeof setTimeout>;
  /** whether the stream has to wait until the user authorizes */
  #needsAuthorization = false;
  /** times the server refused a stream after an authorization, since it last opened one */
  #refusals = 0;
  /** whether the stream is being opened because the user has authorized */
  #isResuming = false;
  /** whether the user has authorized since the server was last asked for a stream */
  #isAuthorized = false;
  #isClosed = false;

  /**
   * prepares a stream without opening it
   * @param context how to reach the server
   */
  constructor(context: SubscriptionContext) {
    this.#context = context;
  }

  /**
   * changes what the stream carries
   * @param revise returns the notifications wanted, given those wanted so far
   * @returns notifications the server agreed to send
   * @throws {AuthorizationRequiredError} when the change only applies once the user has authorized
   * @throws {Error} when the server refuses the stream, leaving the previous wish in place
   */
  public async update(
    revise: (filter: SubscriptionFilter) => SubscriptionFilter,
  ): Promise<SubscriptionFilter> {
    return this.#enqueue(async () => {
      const previous = this.#filter;
      this.#filter = revise(previous);

      try {
        return await this.#replace();
      } catch (error) {
        if (error instanceof AuthorizationRequiredError) {
          this.#awaitAuthorization();

          throw error;
        }

        this.#filter = previous;

        if (!this.#current && !isEmpty(previous)) {
          this.#scheduleReopen(error);
        }

        throw error;
      }
    });
  }

  /**
   * takes in a notification that concerns a stream rather than the client
   * @param notification notification received from the server
   * @returns true when nobody else needs to see it
   */
  public receive(notification: McpServerNotification): boolean {
    const { method, params } = notification as StreamNotification;

    if (method === 'notifications/cancelled') {
      const cancelled = this.#streams.get(params?.requestId ?? '');
      if (cancelled) {
        this.#end(cancelled, new Error('Server cancelled the stream'));
      }

      return !!cancelled;
    }

    const id = params?._meta?.[META_KEYS.SUBSCRIPTION_ID];
    if (id === undefined) {
      return false;
    }

    const stream = this.#streams.get(id as RequestId);

    if (method === 'notifications/subscriptions/acknowledged') {
      stream?.acknowledged.resolve(params?.notifications ?? {});

      return true;
    }

    return !stream; // drop what arrives late on a stream already given up
  }

  /** opens the stream that had to wait until the user authorized */
  public async resume(): Promise<void> {
    this.#isAuthorized = true;
    await this.#enqueue(async () => {
      if (!this.#needsAuthorization || this.#isClosed) {
        return;
      }

      this.#needsAuthorization = false;
      this.#isResuming = true;
      await this.#restore();
      this.#isResuming = false;
    });
  }

  /** stops listening for good */
  public close(): void {
    this.#isClosed = true;
    this.#current = undefined;
    clearTimeout(this.#reopenTimer);

    for (const { acknowledged } of this.#streams.values()) {
      acknowledged.reject(new Error('Connection closed'));
    }

    this.#streams.clear();
  }

  /**
   * runs a change after those asked for earlier
   * @param change change to apply
   * @returns outcome of the change
   */
  async #enqueue<T>(change: () => Promise<T>): Promise<T> {
    const outcome = this.#changes.then(change);
    this.#changes = outcome.catch(() => undefined); // the caller handles it

    return outcome;
  }

  /**
   * opens a stream for the wanted notifications and ends the previous one
   * @returns notifications the server agreed to send
   */
  async #replace(): Promise<SubscriptionFilter> {
    clearTimeout(this.#reopenTimer);

    const previous = this.#current;
    let accepted: SubscriptionFilter = {};

    if (isEmpty(this.#filter)) {
      this.#current = undefined;
    } else {
      accepted = await this.#open();
    }

    if (previous && this.#streams.delete(previous.id)) {
      await this.#context.cancel(previous.id);
    }

    return accepted;
  }

  /**
   * opens a stream for the wanted notifications
   * @returns notifications the server agreed to send
   */
  async #open(): Promise<SubscriptionFilter> {
    this.#isAuthorized = false;

    const { id, result } = this.#context.listen(this.#filter);
    const stream: Stream = { id, acknowledged: Promise.withResolvers() };
    this.#streams.set(id, stream);

    result.then(
      () => this.#end(stream, new Error('Server ended the stream')),
      (error: unknown) => this.#end(stream, error),
    );

    const accepted = await stream.acknowledged.promise;

    if (!this.#streams.has(id)) {
      throw new Error('Server ended the stream right after opening it');
    }

    this.#current = stream;
    this.#openedAt = Date.now();
    this.#needsAuthorization = false;
    this.#refusals = 0;

    return accepted;
  }

  /**
   * reacts to a stream the client didn't end itself
   * @param stream stream that ended
   * @param reason why it ended
   */
  #end(stream: Stream, reason: unknown): void {
    if (!this.#streams.delete(stream.id)) {
      return; // already given up by the client
    }

    // whoever is still opening the stream learns about it from here
    stream.acknowledged.reject(reason);

    if (this.#current !== stream) {
      return;
    }

    this.#current = undefined;

    // a server ending every stream right away must not be asked in a loop
    if (Date.now() - this.#openedAt >= STABLE_AFTER) {
      this.#attempts = 0;
    }

    this.#scheduleReopen(reason);
  }

  /**
   * plans the next attempt to get a lost stream back
   * @param reason why the stream is gone
   */
  #scheduleReopen(reason: unknown): void {
    const { log } = this.#context;

    if (this.#isClosed) {
      return;
    }

    if (reason instanceof AuthorizationRequiredError) {
      // asking again would send the user to the sign-in page every time
      this.#awaitAuthorization();

      return;
    }

    if (reason instanceof JsonRpcError) {
      log?.('warn', 'Server refuses to send change notifications', {
        error: jsonifyError(reason),
      });

      return;
    }

    const delay = Math.min(
      REOPEN_DELAY * 2 ** this.#attempts++,
      MAX_REOPEN_DELAY,
    );
    log?.('debug', 'Reopening the stream of change notifications', { delay });

    this.#reopenTimer = setTimeout(() => {
      void this.#reopen();
    }, delay);
  }

  /** leaves the stream closed until the user authorizes */
  #awaitAuthorization(): void {
    this.#refusals += this.#isResuming ? 1 : 0;

    // authorizing again and again would not change the server's mind
    if (this.#refusals >= MAX_REFUSALS) {
      this.#needsAuthorization = false;
      this.#context.log?.(
        'warn',
        'Server refuses to send change notifications despite authorization',
      );

      return;
    }

    this.#needsAuthorization = true;

    // the user may be done before the request that asked for it has failed
    if (this.#isAuthorized) {
      void this.resume();
    }
  }

  /** gets a lost stream back unless a change of the wanted notifications did */
  async #reopen(): Promise<void> {
    await this.#enqueue(async () => {
      if (!this.#current && !this.#isClosed) {
        await this.#restore();
      }
    });
  }

  /** opens the wanted stream, trying again later when that fails */
  async #restore(): Promise<void> {
    try {
      await this.#replace();
      this.#context.onReopen(this.#filter);
    } catch (error) {
      this.#scheduleReopen(error);
    }
  }
}

/**
 * tells whether a filter asks for nothing
 * @param filter notifications wanted
 * @returns true when no stream is needed for it
 */
function isEmpty(filter: SubscriptionFilter): boolean {
  return Object.values(filter).every(
    (wanted) => !(Array.isArray(wanted) ? wanted.length > 0 : wanted),
  );
}
