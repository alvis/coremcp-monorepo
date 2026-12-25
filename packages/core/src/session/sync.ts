import { jsonifyError } from '#error';

import type { Log } from '#logging';

import type { SessionEvent } from './types';

/**
 * updates activity timestamps based on an event
 * @param event the event to process
 * @param firstActivity current first activity timestamp or null
 * @param lastActivity current last activity timestamp or null
 * @returns updated timestamps
 */
export function updateActivityTimestamps(
  event: SessionEvent,
  firstActivity: number | null,
  lastActivity: number | null,
): { firstActivity: number; lastActivity: number } {
  return {
    firstActivity: Math.min(firstActivity ?? Infinity, event.occurredAt),
    lastActivity: Math.max(lastActivity ?? 0, event.occurredAt),
  };
}

/**
 * handles failures of work that nobody waits for, which could end the process
 *
 * events that could not be saved are saved with the next one.
 * @param sessionId session the work is for
 * @param log optional logger
 * @returns handler for the error
 */
export function createFailureHandler(
  sessionId: string,
  log?: Log,
): (error: unknown) => void {
  return (error) => {
    log?.('error', 'failed to follow up on a session event', {
      sessionId,
      error: jsonifyError(error),
    });
  };
}
