import { mkdirSync, watch } from 'node:fs';

import { loadSessionFile, parseSessionFilename } from '#file-operations';

import type { FSWatcher } from 'node:fs';

import type { RecordedSessionEvent, SessionEvent } from '@coremcp/core';

/** function called with every new event of a session */
export type SessionEventListener = (event: SessionEvent) => void;

/** everyone who follows a session */
interface Subscription {
  /** when the first listener subscribed, older events are not new */
  since: number;
  /** events that the listeners have been told about */
  emittedIds: Set<string>;
  /** who to tell about new events */
  listeners: Set<SessionEventListener>;
}

/** tells listeners about new events, including those that other processes store */
export class SessionSubscriptions {
  readonly #storeDirectory: string;
  readonly #subscriptions = new Map<string, Subscription>();
  #watcher?: FSWatcher;

  /**
   * creates subscriptions to the sessions in a directory
   * @param storeDirectory directory with the session files
   */
  constructor(storeDirectory: string) {
    this.#storeDirectory = storeDirectory;
  }

  /**
   * registers an event listener
   * @param sessionId session to listen to
   * @param listener function to handle events
   * @returns function to unsubscribe the listener
   */
  public add(sessionId: string, listener: SessionEventListener): () => void {
    const subscription = this.#subscriptions.get(sessionId) ?? {
      since: Date.now(),
      emittedIds: new Set(),
      listeners: new Set(),
    };
    subscription.listeners.add(listener);
    this.#subscriptions.set(sessionId, subscription);
    this.#startWatching();

    return () => {
      subscription.listeners.delete(listener);
      if (
        subscription.listeners.size === 0 &&
        this.#subscriptions.get(sessionId) === subscription
      ) {
        this.#subscriptions.delete(sessionId);
      }
      if (this.#subscriptions.size === 0) {
        this.#stopWatching();
      }
    };
  }

  /**
   * tells listeners about events they have not heard of
   * @param sessionId session the events belong to
   * @param events events in the store
   */
  public emit(sessionId: string, events: RecordedSessionEvent[]): void {
    const subscription = this.#subscriptions.get(sessionId);
    if (!subscription) {
      return;
    }

    const { since, emittedIds, listeners } = subscription;
    for (const event of events) {
      if (event.recordedAt < since || emittedIds.has(event.id)) {
        continue;
      }

      emittedIds.add(event.id);
      for (const listener of listeners) {
        try {
          listener(event);
        } catch {
          // ignore listener errors
        }
      }
    }
  }

  /** watches the directory for changes that other processes make */
  #startWatching(): void {
    if (this.#watcher) {
      return;
    }

    try {
      mkdirSync(this.#storeDirectory, { recursive: true });
      this.#watcher = watch(
        this.#storeDirectory,
        // a server that has stopped must not be kept running
        { persistent: false },
        (_, filename) => void this.#emitStoredEvents(filename),
      );
      this.#watcher.on('error', () => this.#stopWatching());
    } catch {
      // without a watcher, listeners still hear about events of this process
    }
  }

  /** stops watching the directory */
  #stopWatching(): void {
    this.#watcher?.close();
    this.#watcher = undefined;
  }

  /**
   * tells listeners what is new in a file
   * @param filename name of the file that changed
   */
  async #emitStoredEvents(filename: string | null): Promise<void> {
    const sessionId = filename && parseSessionFilename(filename);
    if (!sessionId || !this.#subscriptions.has(sessionId)) {
      return;
    }

    // a file that cannot be read now is read again after its next change
    const data = await loadSessionFile(this.#storeDirectory, sessionId).catch(
      () => null,
    );
    this.emit(sessionId, data?.events ?? []);
  }
}
