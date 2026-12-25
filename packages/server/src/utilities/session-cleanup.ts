/**
 * session cleanup utilities for mcp server
 *
 * provides functions for cleaning up inactive sessions based on
 * configurable inactivity timeout thresholds.
 * @module
 */

import { jsonifyError } from '@coremcp/core';

import { DEFAULT_INACTIVITY_TIMEOUT_MS } from '#constants/defaults';

import { cleanupSessionSubscriptions } from './subscription-manager';

import type { Log, Session, SessionStore } from '@coremcp/core';

import type { SubscriptionMap } from './subscription-manager';

/** context required for performing session cleanup operations */
export interface SessionCleanupContext {
  /** map of active sessions keyed by session id */
  activeSessions: Map<string, Session>;
  /** subscription map for resource notifications */
  subscriptions: SubscriptionMap;
  /** optional session storage backend */
  sessionStorage?: SessionStore;
  /** optional logger */
  log?: Log;
}

/**
 * cleans up sessions that have been inactive beyond the specified threshold
 *
 * iterates over all active sessions, checking the timestamp of their last event.
 * sessions with an open stream or a running request are kept. others exceeding the inactivity threshold are removed from the active sessions map,
 * dropped from storage, and have their subscriptions cleaned up.
 * @param context server state needed for cleanup operations
 * @param inactivityTimeoutMs milliseconds of inactivity threshold (default: 300000 = 5 minutes)
 * @returns number of sessions cleaned up
 */
export function cleanupInactiveSessions(
  context: SessionCleanupContext,
  inactivityTimeoutMs = DEFAULT_INACTIVITY_TIMEOUT_MS,
): number {
  const { activeSessions, subscriptions, log } = context;
  const now = Date.now();
  let count = 0;

  for (const [sessionId, session] of activeSessions) {
    // get last activity time from session events
    const lastEvent = session.events.at(-1);
    const lastActivity = lastEvent?.recordedAt ?? lastEvent?.occurredAt ?? now;

    // a client that only listens leaves no events
    if (session.isInUse || now - lastActivity < inactivityTimeoutMs) {
      continue;
    }

    // remove from active sessions
    activeSessions.delete(sessionId);
    session.unwatchStore();

    // remove from storage
    void dropStoredSession(sessionId, context);

    // unsubscribe from all resources
    cleanupSessionSubscriptions(
      subscriptions,
      sessionId,
      session.subscriptions,
    );

    count++;
    log?.('info', 'inactive session cleaned up', {
      sessionId,
      inactivityTimeoutMs,
    });
  }

  if (count > 0) {
    log?.('info', 'session cleanup completed', {
      sessionsCleanedUp: count,
      inactivityTimeoutMs,
    });
  }

  return count;
}

/**
 * removes a session from storage, while nobody waits for it
 * @param sessionId session to remove
 * @param context server state needed for cleanup operations
 */
async function dropStoredSession(
  sessionId: string,
  context: SessionCleanupContext,
): Promise<void> {
  const { sessionStorage, log } = context;

  try {
    await sessionStorage?.drop(sessionId);
  } catch (error) {
    log?.('error', 'failed to drop an inactive session', {
      sessionId,
      error: jsonifyError(error),
    });
  }
}
