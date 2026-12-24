/** requests sent from the test server to its client, awaiting the answer */

import { randomUUID } from 'node:crypto';

import type { Session } from '@coremcp/core';
import type { JsonifibleValue } from '@coremcp/protocol';

/** timeout in milliseconds for waiting on client responses to server-initiated requests */
const SERVER_REQUEST_TIMEOUT = 30_000;

/** resolver pair for a pending server-initiated request awaiting client response */
interface PendingResponse {
  /** resolves the pending promise with the client's result payload */
  resolve: (value: unknown) => void;
  /** rejects the pending promise with the client's error payload */
  reject: (reason?: unknown) => void;
}

/** event recorded on a session */
type SessionEventInput = Parameters<Session['addEvent']>[0];

/** requests waiting for the client, by request id */
const pendingResponses = new Map<string, PendingResponse>();

/** sessions whose addEvent method already reports client responses */
const wrappedSessions = new WeakSet<Session>();

/**
 * sends a server-initiated JSON-RPC request to the client and awaits the response
 * @param session current MCP session
 * @param method JSON-RPC method name
 * @param params request parameters
 * @returns the client's result payload from the JSON-RPC response
 */
export async function sendServerRequest(
  session: Session,
  method: string,
  params: Record<string, JsonifibleValue>,
): Promise<unknown> {
  ensureResponseInterceptor(session);

  const requestId = `srv-${randomUUID()}`;
  const { promise, resolve, reject } = Promise.withResolvers<unknown>();

  const timer = setTimeout(() => {
    pendingResponses.delete(requestId);
    reject(
      new Error(
        `Server request timed out after ${SERVER_REQUEST_TIMEOUT}ms: ${method}`,
      ),
    );
  }, SERVER_REQUEST_TIMEOUT);

  pendingResponses.set(requestId, {
    resolve: (value) => {
      clearTimeout(timer);
      resolve(value);
    },
    reject: (reason) => {
      clearTimeout(timer);
      reject(reason);
    },
  });

  await session.notify({ id: requestId, method, params });

  return promise;
}

/**
 * makes a session report the client's responses, once per session
 *
 * the session records a response as an event, so wrapping addEvent is how the
 * test server learns about it.
 * @param session session to install the response interceptor on
 */
function ensureResponseInterceptor(session: Session): void {
  if (wrappedSessions.has(session)) {
    return;
  }

  wrappedSessions.add(session);

  const originalAddEvent = session.addEvent.bind(session);

  session.addEvent = async (partial, options) => {
    await originalAddEvent(partial, options);
    settlePendingResponse(partial);
  };
}

/**
 * settles the request that an event answers, if it answers one
 * @param event event recorded on a session
 */
function settlePendingResponse(event: SessionEventInput): void {
  if (
    event.type !== 'client-message' ||
    event.responseToRequestId === undefined
  ) {
    return;
  }

  const requestId = String(event.responseToRequestId);
  const pending = pendingResponses.get(requestId);

  if (!pending) {
    return;
  }

  pendingResponses.delete(requestId);

  const { message } = event;

  if ('error' in message && message.error) {
    pending.reject(message.error);
  } else {
    pending.resolve('result' in message ? message.result : undefined);
  }
}
