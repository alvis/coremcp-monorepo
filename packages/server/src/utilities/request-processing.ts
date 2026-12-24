import {
  getVersionedValidators,
  JSONRPC_VERSION,
  JsonRpcError,
  MCP_ERROR_CODES,
} from '@coremcp/protocol';

import { methodToHandlerMap } from '#handlers';
import { isInputRequired } from '#stateless/result';

import { handleMessageError, validateRequest } from './error-handler';

import type { Log, Session } from '@coremcp/core';
import type { JsonRpcMessage, JsonRpcRequestEnvelope } from '@coremcp/protocol';

import type { ServerRequestHandler } from '#types';

/** request being answered and the connection it arrived on */
export interface RequestContext {
  /** request envelope to answer */
  message: JsonRpcRequestEnvelope;
  /** session the request belongs to */
  session: Session;
  /** sends the response back to the client */
  write: (msg: JsonRpcMessage) => Promise<void>;
  /** channel the request arrived on */
  channelId: string;
}

/**
 * processes an incoming json-rpc request message
 *
 * validates the request against the session's protocol version, routes it to
 * its handler and writes the result. failures are written back as error
 * responses rather than thrown.
 * @param context request being answered and the connection it arrived on
 * @param dependencies server parts the request is processed with
 * @param dependencies.handlers handlers answering each method
 * @param dependencies.log optional logger for operation tracing
 */
export async function processRequest(
  context: RequestContext,
  dependencies: { handlers: ServerRequestHandler; log?: Log },
): Promise<void> {
  const { message, session, write, channelId } = context;
  const { handlers, log } = dependencies;

  log?.('debug', `processing JSON-RPC request: ${message.method}`, {
    messageId: message.id,
    messageMethod: message.method,
  });
  await session.addEvent({ type: 'client-message', channelId, message });

  const { signal: abort } = session.startRequest(message.id, message);

  try {
    const validators = await getVersionedValidators(session.protocolVersion);
    const handle = handlers[methodToHandlerMap[message.method] ?? ''];
    const verify = validators.requests[message.method];

    if (!(handle && verify)) {
      throw new JsonRpcError({
        code: MCP_ERROR_CODES.METHOD_NOT_FOUND,
        message: `Unknown request: ${message.method}`,
      });
    }

    const { params } = validateRequest(verify, message);
    const result = await handle(params, { abort, session, channelId });

    if (isInputRequired(result)) {
      throw new JsonRpcError({
        code: MCP_ERROR_CODES.INTERNAL_ERROR,
        message: `${message.method} needs input from the client, which takes a protocol version newer than ${session.protocolVersion}`,
      });
    }

    const responseMessage: JsonRpcMessage = {
      jsonrpc: JSONRPC_VERSION,
      id: message.id,
      result,
    };
    await write(responseMessage);
    await session.addEvent({
      type: 'server-message',
      channelId,
      responseToRequestId: responseMessage.id,
      message: responseMessage,
    });

    log?.('debug', `JSON-RPC request completed: ${message.method}`, {
      messageId: message.id,
      messageMethod: message.method,
    });
  } catch (exception) {
    await handleMessageError({
      message,
      exception,
      session,
      log,
      write,
      channelId,
    });
  } finally {
    session.endRequest(message.id);
  }
}
