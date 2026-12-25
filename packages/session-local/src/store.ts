import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { appendEvents, SessionStore } from '@coremcp/core';

import { runExclusively } from '#exclusive';
import {
  deleteSessionFile,
  getSessionFilePath,
  listSessionsUnchangedSince,
  loadSessionFile,
  saveSessionFile,
} from '#file-operations';
import { computeLastActivity } from '#session-activity';
import { SessionSubscriptions } from '#subscriptions';

import type { SessionData, SessionEvent } from '@coremcp/core';

import type { SessionEventListener } from '#subscriptions';
import type { LocalSessionStoreOptions } from '#types';

/** json file-based session storage implementation */
export class LocalSessionStore extends SessionStore {
  public readonly capabilities = { push: true };
  readonly #storeDirectory: string;
  readonly #sessionTimeout?: number;
  readonly #subscriptions: SessionSubscriptions;

  /**
   * creates new json session storage with specified directory
   * @param options configuration for session storage
   */
  constructor(options?: LocalSessionStoreOptions) {
    super();

    this.#storeDirectory = resolve(options?.storeDirectory ?? 'sessions');
    this.#sessionTimeout = options?.sessionTimeout;
    this.#subscriptions = new SessionSubscriptions(this.#storeDirectory);
  }

  /**
   * stores session data to json file
   * @param data session instance to store
   */
  public async set(data: SessionData): Promise<void> {
    await this.#changeSession(data.id, async () => {
      await mkdir(this.#storeDirectory, { recursive: true });

      const stored = await loadSessionFile(this.#storeDirectory, data.id);
      const { events, newEvents } = appendEvents(
        stored?.events ?? [],
        data.events,
      );
      await saveSessionFile(this.#storeDirectory, { ...data, events });
      this.#subscriptions.emit(data.id, newEvents);
    });

    await this.#dropExpiredSessions();
  }

  /**
   * retrieves session data from json file
   * @param sessionId unique identifier of the session
   * @returns session instance or null if not found
   */
  public async get(sessionId?: string): Promise<SessionData | null> {
    if (!sessionId) {
      return null;
    }

    return this.#changeSession(sessionId, async () => {
      const data = await loadSessionFile(this.#storeDirectory, sessionId);
      if (data && this.#isExpired(data)) {
        await deleteSessionFile(this.#storeDirectory, sessionId);

        return null;
      }

      return data;
    });
  }

  /**
   * deletes session data from json file
   * @param sessionId unique identifier of the session
   */
  public async drop(sessionId: string): Promise<void> {
    await this.#changeSession(sessionId, async () =>
      deleteSessionFile(this.#storeDirectory, sessionId),
    );
  }

  /**
   * pulls new events from the store after the given event ID
   * @param sessionId the session ID to pull events for
   * @param lastEventId the ID of the last event the client has seen
   * @returns array of new events
   */
  public async pullEvents(
    sessionId: string,
    lastEventId: string,
  ): Promise<SessionEvent[]> {
    const stored = await loadSessionFile(this.#storeDirectory, sessionId);
    const events = stored?.events ?? [];

    // without the last event, the client gets everything
    return events.slice(events.findIndex(({ id }) => id === lastEventId) + 1);
  }

  /**
   * pushes events to the store
   * @param sessionId the session ID to push events for
   * @param events array of events to push
   * @returns promise resolving to the stored events
   */
  public async pushEvents(
    sessionId: string,
    events: SessionEvent[],
  ): Promise<SessionEvent[]> {
    return this.#changeSession(sessionId, async () => {
      const stored = await loadSessionFile(this.#storeDirectory, sessionId);
      if (!stored) {
        // session not found, so there is nothing to add to
        return [];
      }

      const { events: allEvents, newEvents } = appendEvents(
        stored.events,
        events,
      );
      if (newEvents.length > 0) {
        await saveSessionFile(this.#storeDirectory, {
          ...stored,
          events: allEvents,
        });
        this.#subscriptions.emit(sessionId, newEvents);
      }

      return newEvents;
    });
  }

  /**
   * registers an event listener
   * @param sessionId session identifier to listen for events from
   * @param listener function to handle events
   * @returns function to unsubscribe the listener
   */
  public subscribe(
    sessionId: string,
    listener: SessionEventListener,
  ): () => void {
    return this.#subscriptions.add(sessionId, listener);
  }

  /**
   * works on a session while nobody else in this process does
   * @template T result of the work
   * @param sessionId session to work on
   * @param change work to do
   * @returns result of the work
   */
  async #changeSession<T>(
    sessionId: string,
    change: () => Promise<T>,
  ): Promise<T> {
    return runExclusively(
      getSessionFilePath(this.#storeDirectory, sessionId),
      change,
    );
  }

  /**
   * tells whether a session has been inactive for too long
   * @param data session to check
   * @returns true once the timeout has passed since the last event
   */
  #isExpired(data: SessionData): boolean {
    return (
      !!this.#sessionTimeout &&
      Date.now() - computeLastActivity(data.events) > this.#sessionTimeout
    );
  }

  /** deletes sessions that have been inactive for too long */
  async #dropExpiredSessions(): Promise<void> {
    if (!this.#sessionTimeout) {
      return;
    }

    const sessionIds = await listSessionsUnchangedSince(
      this.#storeDirectory,
      Date.now() - this.#sessionTimeout,
    );
    // getting an expired session deletes it
    // and one that cannot be deleted does not concern the caller
    await Promise.allSettled(sessionIds.map(async (id) => this.get(id)));
  }
}
