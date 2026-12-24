/**
 * session standing in for a single request
 *
 * handlers read the client, the catalog and the notification channel from a
 * session. a request without one gets its own, which ends with the response.
 * @module
 */

import { generateBase62Uuid, jsonifyError, Session } from '@coremcp/core';

import { createSessionData } from '#utilities';

import type { Log } from '@coremcp/core';
import type {
  Implementation,
  JsonRpcMessage,
  Prompt,
  Resource,
  ResourceTemplate,
  ServerCapabilities,
  Tool,
} from '@coremcp/protocol';

import type { RequestMetadata } from './metadata';

/** what a server offers to every client */
export interface ServerProfile {
  /** name and version of the server */
  serverInfo: Implementation;
  /** features the server supports */
  capabilities: ServerCapabilities;
  /** optional usage instructions for the server */
  instructions?: string;
  /** available tools */
  tools: Tool[];
  /** available prompts */
  prompts: Prompt[];
  /** available resources */
  resources: Resource[];
  /** available resource templates */
  resourceTemplates: ResourceTemplate[];
}

/** request a session is created for */
export interface RequestSessionParams {
  /** what the request says about itself and its client */
  metadata: RequestMetadata;
  /** what the server offers */
  profile: ServerProfile;
  /** authenticated user, undefined for anonymous */
  userId?: string;
  /** sends a notification ahead of the response */
  write: (message: JsonRpcMessage) => Promise<void>;
  /** optional logger for notifications that cannot be sent */
  log?: Log;
}

/**
 * creates a session that lasts for one request
 * @param params request the session is created for
 * @returns session forwarding the handler's notifications about the request
 */
export function createRequestSession(params: RequestSessionParams): Session {
  const { metadata, profile, userId, write, log } = params;
  const { capabilities, ...offering } = profile;

  const session = new Session(
    createSessionData({
      ...offering,
      sessionId: generateBase62Uuid(),
      protocolVersion: metadata.protocolVersion,
      userId,
      // clients may keep their name to themselves
      clientInfo: metadata.clientInfo ?? { name: 'unknown', version: '' },
      clientCapabilities: metadata.clientCapabilities,
      serverCapabilities: capabilities,
    }),
    {},
  );
  session.logLevel = metadata.logLevel ?? null;
  session.addListener((event) => {
    if (event.type !== 'server-message') {
      return;
    }

    const { message } = event;

    if (isAboutRequest(message, metadata)) {
      void write(message).catch((error: unknown) =>
        log?.('error', 'failed to send a notification', {
          method: message.method,
          error: jsonifyError(error),
        }),
      );
    } else {
      log?.('debug', 'dropped a message that has no place on a response', {
        method: message.method,
      });
    }
  });

  return session;
}

/**
 * tells notifications about a request from messages that belong elsewhere
 *
 * list and resource changes go to subscriptions/listen streams, requests to
 * the client no longer exist, and logs are only sent when asked for.
 * @param message message a handler sends through the session
 * @param metadata what the request says about itself
 * @returns whether the message may precede the response
 */
function isAboutRequest(
  message: JsonRpcMessage,
  metadata: RequestMetadata,
): boolean {
  switch (message.method) {
    case 'notifications/progress':
      return true;
    case 'notifications/message':
      return metadata.logLevel !== undefined;
    default:
      return false;
  }
}
