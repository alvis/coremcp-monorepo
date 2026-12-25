import type { RecordedSessionEvent, SessionEvent } from '../types';

/**
 * adds events after those that a store has already, unless they are known
 *
 * keeping the order of arrival lets others read on from the last event they have seen.
 * @param storedEvents what the store has already
 * @param events what a session wants to store
 * @returns all events to store, and those that are new
 */
export function appendEvents(
  storedEvents: RecordedSessionEvent[],
  events: SessionEvent[],
): { events: RecordedSessionEvent[]; newEvents: RecordedSessionEvent[] } {
  const recordedAt = Date.now();
  const storedIds = new Set(storedEvents.map(({ id }) => id));
  const newEvents = events
    .filter(({ id }) => !storedIds.has(id))
    .map((event) => ({ ...event, recordedAt }));

  return { events: [...storedEvents, ...newEvents], newEvents };
}
