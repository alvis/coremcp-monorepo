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

  const timestamps = data.events.map((e) => e.occurredAt);

  return {
    events: [...data.events],
    firstActivity: Math.min(...timestamps),
    lastActivity: Math.max(...timestamps),
    lastPulledEventId: data.events.at(-1)?.id ?? null,
  };
}
