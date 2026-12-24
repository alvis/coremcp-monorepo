/**
 * finding out whether a server needs a session
 * @module
 * @see https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning#backward-compatibility-with-initialization-based-versions
 */

import {
  JsonRpcError,
  MCP_ERROR_CODES,
  SESSION_PROTOCOL_VERSIONS,
} from '@coremcp/protocol';

import { AuthorizationRequiredError } from '#connector/error';

import type { InitializeResult, JsonifibleValue } from '@coremcp/protocol';

import type { ProtocolMode } from '#types';

/** errors only a server that knows stateless requests answers with */
const STATELESS_ERROR_CODES: ReadonlySet<number> = new Set([
  MCP_ERROR_CODES.HEADER_MISMATCH,
  MCP_ERROR_CODES.MISSING_CLIENT_CAPABILITY,
  MCP_ERROR_CODES.UNSUPPORTED_PROTOCOL_VERSION,
]);

/** ways to open a connection and when to use them */
export interface NegotiationContext {
  /** generation of the protocol the caller allows */
  mode: ProtocolMode;
  /** milliseconds to wait for a server to answer discovery */
  timeout: number;
  /** aborts once the connection is given up */
  signal: AbortSignal;
  /** asks the server what it supports, without a session */
  discover: () => Promise<InitializeResult>;
  /** opens a session */
  initialize: () => Promise<InitializeResult>;
}

/** outcome of opening a connection */
export interface NegotiatedConnection {
  /** what the server reported about itself */
  server: InitializeResult;
  /** whether requests go without a session */
  isStateless: boolean;
}

/**
 * opens a connection the newest way the server understands
 * @param context ways to open the connection and when to use them
 * @returns what the server reported and whether it needs a session
 */
export async function negotiateConnection(
  context: NegotiationContext,
): Promise<NegotiatedConnection> {
  const { mode, timeout, signal, discover, initialize } = context;

  if (mode === 'session') {
    return { server: await initialize(), isStateless: false };
  }

  const discovery = discover();

  if (mode === 'stateless') {
    return { server: await discovery, isStateless: true };
  }

  // a server that is slow to start may answer after the client stopped waiting
  let lateAnswer: InitializeResult | undefined;
  discovery.then(
    (server) => {
      lateAnswer = server;
    },
    () => undefined, // reported by the race below
  );

  try {
    const server = await withTimeout(discovery, timeout);

    return { server, isStateless: true };
  } catch (error) {
    signal.throwIfAborted();

    if (!allowsSession(error)) {
      throw error;
    }
  }

  try {
    return { server: await initialize(), isStateless: false };
  } catch (error) {
    if (lateAnswer) {
      return { server: lateAnswer, isStateless: true };
    }

    throw error;
  }
}

/**
 * tells whether a server may still accept a session after refusing discovery
 *
 * servers without stateless support refuse discovery in all kinds of ways, so
 * only an error that proves such support rules a session out. a server that
 * wants the user to authorize would want the same before opening a session.
 * @param error reason discovery failed
 * @returns true when opening a session is worth trying
 */
function allowsSession(error: unknown): boolean {
  if (error instanceof AuthorizationRequiredError) {
    return false;
  }

  if (
    !(error instanceof JsonRpcError) ||
    !STATELESS_ERROR_CODES.has(error.code)
  ) {
    return true;
  }

  const supported = readSupportedVersions(error.data);

  return SESSION_PROTOCOL_VERSIONS.some((version) =>
    supported.includes(version),
  );
}

/**
 * reads the versions a server offers when it refuses the requested one
 * @param data details attached to the error
 * @returns versions offered, none when the error doesn't tell
 */
function readSupportedVersions(data: JsonifibleValue): JsonifibleValue[] {
  const { supported } = (data ?? {}) as { supported?: JsonifibleValue };

  return Array.isArray(supported) ? supported : [];
}

/**
 * stops waiting for a promise after a while
 * @param promise outcome to wait for
 * @param timeout milliseconds to wait
 * @returns value the promise resolved to in time
 */
async function withTimeout<T>(
  promise: Promise<T>,
  timeout: number,
): Promise<T> {
  const { promise: expiry, reject } = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    reject(new Error(`Server did not answer within ${timeout} ms`));
  }, timeout);

  try {
    return await Promise.race([promise, expiry]);
  } finally {
    clearTimeout(timer);
  }
}
