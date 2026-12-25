import type { SessionData, SessionEvent } from './types';

/** result of initializing session from events */
export interface SessionInitResult {
  events: SessionEvent[];
  firstActivity: number | null;
  lastActivity: number | null;
  /** last event in the order of the store */
  lastPulledEventId: string | null;
}

/**
 * initializes session state from event data
 * @param data session data containing events
 * @returns initialized session state with computed timestamps
 */
export function initializeFromEvents(data: SessionData): SessionInitResult {
  if (data.events.length === 0) {
    return {
      events: [],
      firstActivity: null,
      lastActivity: null,
      lastPulledEventId: null,
    };
  }

  const events = sortEvents(data.events);
  const timestamps = events.map((e) => e.occurredAt);

  return {
    events,
    firstActivity: Math.min(...timestamps),
    lastActivity: Math.max(...timestamps),
    lastPulledEventId: data.events.at(-1)?.id ?? null,
  };
}

/**
 * puts events in the order in which they occurred
 * @param events array of session events
 * @returns sorted copy of the events
 */
export function sortEvents(events: SessionEvent[]): SessionEvent[] {
  return events.toSorted((a, b) => a.occurredAt - b.occurredAt);
}
