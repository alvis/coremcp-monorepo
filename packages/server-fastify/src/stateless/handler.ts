/**
 * handling of http requests that need no session
 * @module
 * @see https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http
 */

import { jsonifyError } from '@coremcp/core';
import {
  JSONRPC_VERSION,
  JsonRpcError,
  MCP_ERROR_CODES,
  validateJsonRpcMessage,
} from '@coremcp/protocol';
import { readRequestMetadata } from '@coremcp/server';

import {
  HTTP_ACCEPTED,
  HTTP_BAD_REQUEST,
  HTTP_INTERNAL_SERVER_ERROR,
  HTTP_SERVICE_UNAVAILABLE,
} from '#constants/http';
import { extractConnectionContext } from '#request-context';
import { RequestResponse } from '#stateless/response';
import {
  validateParameterHeaders,
  validateRequestHeaders,
} from '#stateless/validation';
import {
  validateAcceptHeader,
  validateContentType,
  validateOrigin,
} from '#validators';

import type { JsonRpcRequestEnvelope } from '@coremcp/protocol';
import type { ConnectionContext, McpServer } from '@coremcp/server';
import type { FastifyReply, FastifyRequest } from 'fastify';

import type { ResolveUserId } from '#types';

const JSON_TYPE = 'application/json';
const STREAM_TYPE = 'text/event-stream';

/** http exchange and what it is answered with */
export interface StatelessExchange {
  /** the fastify request object */
  request: FastifyRequest;
  /** the fastify reply object */
  reply: FastifyReply;
  /** server answering the request */
  mcpServer: McpServer;
  /** resolves the user from the credentials of the request */
  resolveUserId: ResolveUserId;
  /** aborted once the http server stops taking requests */
  closing: AbortSignal;
}

/**
 * answers a posted message without a session
 * @param exchange http exchange and what it is answered with
 */
export async function handleStatelessPost(
  exchange: StatelessExchange,
): Promise<void> {
  const { request, reply } = exchange;

  validateOrigin(request);
  validateAcceptHeader(request, [JSON_TYPE, STREAM_TYPE]);
  validateContentType(request);

  const message = validateJsonRpcMessage(request.body);

  if (message.method === undefined) {
    throw new JsonRpcError({
      code: MCP_ERROR_CODES.INVALID_REQUEST,
      message: 'Only requests and notifications can be sent to a server',
    });
  }

  if (message.id === undefined) {
    // no notification means anything here, as a request is cancelled by
    // closing its connection
    void reply.code(HTTP_ACCEPTED).send();

    return;
  }

  if (message.method === 'subscriptions/listen') {
    validateAcceptHeader(request, [STREAM_TYPE]);
  }

  await answerRequest(message, exchange);
}

/**
 * answers a request once its headers are known to match its body
 * @param message request to answer
 * @param exchange http exchange and what it is answered with
 */
async function answerRequest(
  message: JsonRpcRequestEnvelope,
  exchange: StatelessExchange,
): Promise<void> {
  const { request, reply, mcpServer, resolveUserId, closing } = exchange;
  const connection = await extractConnectionContext(
    request,
    reply,
    resolveUserId,
  );
  const response = new RequestResponse(reply, acceptsStream(request));
  const context: ConnectionContext = {
    ...connection,
    sessionId: undefined,
    lastEventId: undefined,
    abortSignal: response.signal,
    write: async (outbound) => response.write(outbound),
  };

  try {
    await validateHeaders(message, { request, mcpServer, context });
  } catch (error) {
    const isRejected = error instanceof JsonRpcError;

    if (!isRejected) {
      request.log.error({ error: jsonifyError(error) }, 'failed to find tool');
    }

    void reply
      .code(isRejected ? HTTP_BAD_REQUEST : HTTP_INTERNAL_SERVER_ERROR)
      .send({
        jsonrpc: JSONRPC_VERSION,
        id: message.id,
        error: isRejected
          ? { code: error.code, message: error.message, data: error.data }
          : { code: MCP_ERROR_CODES.INTERNAL_ERROR, message: 'Internal Error' },
      });

    return;
  }

  if (closing.aborted && message.method === 'subscriptions/listen') {
    // nothing would end the stream any more
    void reply.code(HTTP_SERVICE_UNAVAILABLE).send({
      jsonrpc: JSONRPC_VERSION,
      id: message.id,
      error: {
        code: MCP_ERROR_CODES.INTERNAL_ERROR,
        message: 'Server is shutting down',
      },
    });

    return;
  }

  await mcpServer.handleMessage(message, context);
}

/**
 * asserts that the headers of a request match its body
 * @param message request in the body
 * @param exchange request the headers belong to
 * @param exchange.request the fastify request object
 * @param exchange.mcpServer server knowing the tools
 * @param exchange.context connection the request arrived on
 */
async function validateHeaders(
  message: JsonRpcRequestEnvelope,
  exchange: Pick<StatelessExchange, 'request' | 'mcpServer'> & {
    context: ConnectionContext;
  },
): Promise<void> {
  const { request, mcpServer, context } = exchange;
  const { protocolVersion } = readRequestMetadata(message);

  validateRequestHeaders(request.headers, message, protocolVersion);

  const tool =
    message.method === 'tools/call'
      ? await mcpServer.findTool(message, context)
      : undefined;

  if (tool) {
    validateParameterHeaders(request.headers, message, tool);
  }
}

/**
 * tells whether a client can read a stream
 * @param request the fastify request object
 * @returns whether the accept header allows server-sent events
 */
function acceptsStream(request: FastifyRequest): boolean {
  const { accept } = request.headers;

  return !accept || accept.includes(STREAM_TYPE) || accept.includes('*/*');
}
