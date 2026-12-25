import type { SessionEvent } from '@coremcp/core';

/**
 * computes the last activity timestamp from events
 * @param events array of session events
 * @returns the timestamp of the most recent event, or current time if no events
 */
export function computeLastActivity(events: SessionEvent[]): number {
  return events.length === 0
    ? Date.now()
    : events.reduce((last, event) => Math.max(last, event.occurredAt), 0);
}
