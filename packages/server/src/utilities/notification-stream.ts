/**
 * live notification stream utilities for mcp server
 *
 * provides functions for forwarding server-initiated notifications
 * to clients over active SSE connections.
 * @module
 */

import { jsonifyError } from '@coremcp/core';

import { DEFAULT_PULL_INTERVAL_MS } from '#constants/defaults';

import type { Log, Session, SessionEvent, SessionStore } from '@coremcp/core';

import type { ConnectionContext } from '#types';

/** options for starting a live notification stream */
export interface StreamSessionNotificationsOptions {
  /** the active session to stream notifications from */
  session: Session;
  /** connection context for writing to the SSE stream */
  context: ConnectionContext;
  /** optional session storage backend for pull-based sync */
  sessionStorage?: SessionStore;
  /** optional logger */
  log?: Log;
}

/**
 * starts forwarding server-initiated notifications to an open SSE connection
 *
 * listens for new session events and writes server-message events that
 * are not responses to client requests (i.e., notifications) directly
 * to the connection context. for non-push stores, sets up a polling
 * interval to pull remote events periodically.
 * @param options stream configuration including session, context, and optional storage
 * @returns cleanup function that stops streaming and clears polling
 */
export function streamSessionNotifications(
  options: StreamSessionNotificationsOptions,
): () => void {
  const { session, context, sessionStorage, log } = options;

  // collect the channels of existing events so that notifications scoped to
  // channels that existed before this SSE stream opened are treated as stale
  const staleChannels = new Set(
    session.events.map(({ channelId }) => channelId).filter(Boolean),
  );

  const unsubscribeSession = session.addListener(
    (event: SessionEvent): void => {
      // skip response events and notifications scoped to channels that
      // existed before this stream opened (stale notification prevention)
      if (
        event.type === 'server-message' &&
        !event.responseToRequestId &&
        !(event.channelId && staleChannels.has(event.channelId))
      ) {
        void context.write(event.message);
      }
    },
  );

  const interval =
    sessionStorage && !sessionStorage.capabilities.push
      ? setInterval(() => {
          session.sync().catch((error: unknown) => {
            log?.('error', 'failed to read new events of a session', {
              sessionId: session.id,
              error: jsonifyError(error),
            });
          });
        }, DEFAULT_PULL_INTERVAL_MS)
      : undefined;

  return (): void => {
    unsubscribeSession();

    if (interval) {
      clearInterval(interval);
    }
  };
}
