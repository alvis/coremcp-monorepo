/**
 * session resumption utilities for mcp server
 *
 * provides functions for resuming existing sessions from in-memory cache
 * or session storage, with user authorization validation.
 * @module
 */

import { Session } from '@coremcp/core';
import { JsonRpcError, MCP_ERROR_CODES } from '@coremcp/protocol';

import {
  retrieveAndValidateStoredSession,
  validateSessionOwnership,
} from './session-authorization';
import {
  subscribeToResource,
  unsubscribeFromResource,
} from './subscription-manager';

import type { Log, SessionStore } from '@coremcp/core';

import type { ConnectionContext } from '#types';

import type { SubscriptionMap } from './subscription-manager';

/** context required for resuming a session */
export interface ResumeSessionContext {
  /** map of active sessions keyed by session id */
  activeSessions: Map<string, Session>;
  /** sessions being loaded, each settles once it is active or failed to load */
  upcomingSessions: Map<string, Promise<void>>;
  /** subscription map for resource notifications */
  subscriptions: SubscriptionMap;
  /** optional session storage backend */
  sessionStorage?: SessionStore;
  /** optional logger */
  log?: Log;
}

/**
 * resumes an existing session from active sessions or storage
 *
 * checks the in-memory active sessions map first for a fast path.
 * if not found, falls back to session storage for persisted sessions.
 * validates user ownership in both cases.
 * @param connectionContext connection context for the session
 * @param serverContext server state needed for session resumption
 * @returns the resumed session
 * @throws {JsonRpcError} when session ID is missing or session not found
 */
export async function resumeSession(
  connectionContext: ConnectionContext,
  serverContext: ResumeSessionContext,
): Promise<Session> {
  const { activeSessions, upcomingSessions } = serverContext;
  const sessionId = connectionContext.sessionId;

  if (!sessionId) {
    throw new JsonRpcError({
      code: MCP_ERROR_CODES.INVALID_REQUEST,
      message: 'Session ID is required',
    });
  }

  // a stream and a request often arrive together after a restart, and only
  // hear about each other when they share the session
  while (upcomingSessions.has(sessionId)) {
    await upcomingSessions.get(sessionId);
  }

  // check active sessions first (in-memory fast path)
  const activeSession = activeSessions.get(sessionId);

  if (activeSession) {
    // verify user authorization (if session has userId)
    validateSessionOwnership(activeSession.userId, connectionContext.userId);

    return activeSession;
  }

  // fallback to storage for resumed/persisted sessions
  const { promise, resolve } = Promise.withResolvers<void>();
  upcomingSessions.set(sessionId, promise);

  try {
    return await loadSession(sessionId, connectionContext, serverContext);
  } finally {
    upcomingSessions.delete(sessionId);
    resolve();
  }
}

/**
 * loads a session from storage and makes it active
 * @param sessionId session to load
 * @param connectionContext connection context for the session
 * @param serverContext server state needed for session resumption
 * @returns the loaded session
 * @throws {JsonRpcError} when the session is not found or belongs to another user
 */
async function loadSession(
  sessionId: string,
  connectionContext: ConnectionContext,
  serverContext: ResumeSessionContext,
): Promise<Session> {
  const { activeSessions, subscriptions, sessionStorage, log } = serverContext;
  const storedSession = await retrieveAndValidateStoredSession(
    sessionId,
    sessionStorage,
    connectionContext.userId,
  );

  const session = new Session(storedSession, {
    store: sessionStorage,
    log,
    hooks: {
      onSubscribe: (uri) => subscribeToResource(subscriptions, uri, session.id),
      onUnsubscribe: /* istanbul ignore next */ (uri) =>
        unsubscribeFromResource(subscriptions, uri, session.id),
    },
  });

  await openSession(session, connectionContext.channelId);

  // resources the client subscribed to before
  for (const uri of session.subscriptions) {
    subscribeToResource(subscriptions, uri, session.id);
  }

  activeSessions.set(session.id, session);

  return session;
}

/**
 * makes a session follow the store and records that a client has arrived
 * @param session session that is about to become active
 * @param channelId channel the client arrived on
 */
async function openSession(session: Session, channelId: string): Promise<void> {
  session.watchStore();

  try {
    await session.addEvent({ type: 'channel-started', channelId });
  } catch (error) {
    session.unwatchStore();
    throw error;
  }
}

/**
 * opens a session that was just stored, and removes it again when that fails
 * @param session session that is about to become active
 * @param channelId channel the client arrived on
 * @param sessionStorage storage the session is in
 */
export async function openNewSession(
  session: Session,
  channelId: string,
  sessionStorage?: SessionStore,
): Promise<void> {
  try {
    await openSession(session, channelId);
  } catch (error) {
    // the client never learns of the session, so nobody else would remove it
    await sessionStorage?.drop(session.id).catch(() => undefined);
    throw error;
  }
}
