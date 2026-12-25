import { jsonifyError } from '@coremcp/core';
import {
  JsonRpcError,
  MCP_ERROR_CODES,
  validateJsonRpcMessage,
} from '@coremcp/protocol';

import {
  HTTP_ACCEPTED,
  HTTP_BAD_REQUEST,
  HTTP_INTERNAL_SERVER_ERROR,
  HTTP_OK,
  HTTP_SERVICE_UNAVAILABLE,
} from '#constants/http';
import { MCP_ERROR_TO_HTTP_STATUS } from '#constants/mcp';
import { HTTPError } from '#errors';
import { extractConnectionContext } from '#request-context';
import { isStatelessExchange } from '#stateless/detection';
import { handleStatelessPost } from '#stateless/handler';
import { endStream } from '#stream';
import {
  validateAcceptHeader,
  validateContentType,
  validateOrigin,
  validateProtocolVersion,
  validateSessionMethod,
} from '#validators';

import type { JsonRpcMessage } from '@coremcp/protocol';
import type { McpServer } from '@coremcp/server';
import type {
  FastifyPluginAsync,
  FastifyReply,
  FastifyRequest,
  RouteHandlerMethod,
} from 'fastify';

import type { ResolveUserId } from '#types';

/**
 * registers mcp protocol routes for handling json-rpc messages over http
 * @param mcpServer the mcp server instance for request handling
 * @param resolveUserId function to resolve user identifier from request context
 * @returns fastify plugin async function that registers GET, POST, and DELETE routes
 */
export function registerMcpRoutes(
  mcpServer: McpServer,
  resolveUserId: ResolveUserId,
): FastifyPluginAsync {
  return async (fastify) => {
    const closing = new AbortController();

    // a client still being identified when the server closed its streams can
    // open another one, which would keep the connection open for good
    fastify.addHook('preClose', async () => {
      closing.abort();
      await mcpServer.close();
    });

    // a connection kept alive after its response would delay the shutdown
    fastify.addHook('onSend', async (_, reply) => {
      if (closing.signal.aborted) {
        reply.header('connection', 'close');
      }
    });

    fastify.get(
      '/mcp',
      createMcpGetHandler(mcpServer, resolveUserId, closing.signal),
    );

    fastify.post(
      '/mcp',
      createMcpPostHandler(mcpServer, resolveUserId, closing.signal),
    );

    fastify.delete('/mcp', createMcpDeleteHandler(mcpServer, resolveUserId));
  };
}

/**
 * creates handler for DELETE /mcp requests to terminate sessions
 * @param mcpServer the mcp server instance for session management
 * @param resolveUserId function to resolve user identifier from request context
 * @returns route handler method for session termination
 */
function createMcpDeleteHandler(
  mcpServer: McpServer,
  resolveUserId: ResolveUserId,
): RouteHandlerMethod {
  return async (request, reply): Promise<void> => {
    try {
      validateSessionMethod(request);

      const context = await extractConnectionContext(
        request,
        reply,
        resolveUserId,
      );

      validateOrigin(request);
      validateProtocolVersion(context.protocolVersion);

      await mcpServer.terminateSession(context);

      return await reply.code(HTTP_OK).send();
    } catch (error) {
      handleError({ request, reply, error });
    }
  };
}

/**
 * creates handler for GET /mcp requests to resume broken connections
 * @description handles session resumption after connection loss and provides side channel for global notifications
 * @param mcpServer the mcp server instance for session management
 * @param resolveUserId function to resolve user identifier from request context
 * @param closing aborted once the http server stops taking requests
 * @returns route handler method for session resumption
 */
function createMcpGetHandler(
  mcpServer: McpServer,
  resolveUserId: ResolveUserId,
  closing: AbortSignal,
): RouteHandlerMethod {
  return async (request, reply): Promise<void> => {
    // NOTE: GET is for resuming a broken connection or as a side channel to receive global notifications

    try {
      validateSessionMethod(request);

      const context = await extractConnectionContext(
        request,
        reply,
        resolveUserId,
      );

      validateOrigin(request);
      validateAcceptHeader(request, ['text/event-stream']);
      // NOTE: GET requests don't have a body, so no Content-Type validation needed
      validateProtocolVersion(context.protocolVersion);
      // an unknown session would leave the client with a stream that stays silent
      await mcpServer.validateSession(context);

      if (closing.aborted) {
        // nothing would end the stream any more
        return await reply.code(HTTP_SERVICE_UNAVAILABLE).send();
      }

      reply.hijack();

      if (reply.raw.destroyed) {
        return; // the client left while it was being identified
      }

      // a client keeps this stream open for as long as it can, so it has to
      // be ended from here for the server to stop
      const end = (): void => void endStream(reply, closing);
      closing.addEventListener('abort', end, { once: true });
      reply.raw.once('close', () => closing.removeEventListener('abort', end));

      // NOTE: we must send the following headers after validation as the headers sent will be different should the validation step fail
      // configure response as server-sent events stream using raw methods after hijack
      reply.raw.setHeader('content-type', 'text/event-stream');
      reply.raw.setHeader('cache-control', 'no-cache, no-transform');
      reply.raw.setHeader('connection', 'keep-alive');

      // flush response headers immediately so clients can detect the
      // connection is established without waiting for the first event
      reply.raw.flushHeaders();

      await mcpServer.resumeMessage(context);
    } catch (error) {
      return handleError({ request, reply, error });
    }
  };
}

/** parameters for handling a json response to an mcp post request */
interface JsonResponseParams {
  /** the mcp server instance */
  mcpServer: McpServer;
  /** the validated json-rpc message */
  message: JsonRpcMessage;
  /** connection context for the request */
  context: Awaited<ReturnType<typeof extractConnectionContext>>;
  /** fastify reply object */
  reply: FastifyReply;
}

/**
 * handles an mcp post request with a buffered json response
 * @param params json response handling parameters
 * @returns fastify reply with json body or accepted status
 */
async function handleJsonResponse(params: JsonResponseParams): Promise<void> {
  const { mcpServer, message, context, reply } = params;
  const bufferedMessages: JsonRpcMessage[] = [];
  const jsonContext = {
    ...context,
    write: async (outboundMessage: JsonRpcMessage) => {
      bufferedMessages.push(outboundMessage);
    },
  };

  await mcpServer.handleMessage(message, jsonContext, {
    onInitialize: (session) => {
      reply.header('Mcp-Session-Id', session.id);
    },
  });

  if (message.id === undefined) {
    return reply.code(HTTP_ACCEPTED).send();
  }

  const responseMessage = bufferedMessages.find(
    (outboundMessage) => outboundMessage.id === message.id,
  );

  return !responseMessage
    ? reply.code(HTTP_ACCEPTED).send()
    : reply.code(HTTP_OK).send(responseMessage);
}

/**
 * sends an error response on a hijacked connection using raw http methods
 * @param reply fastify reply whose connection has been hijacked
 * @param error the error to serialize into a json-rpc error response
 * @param closing aborted once the http server stops taking requests
 */
async function sendHijackedError(
  reply: FastifyReply,
  error: unknown,
  closing: AbortSignal,
): Promise<void> {
  const statusCode =
    error instanceof JsonRpcError
      ? (MCP_ERROR_TO_HTTP_STATUS[error.code] ?? HTTP_BAD_REQUEST)
      : HTTP_INTERNAL_SERVER_ERROR;

  const errorResponse = {
    jsonrpc: '2.0' as const,
    id: null,
    error:
      error instanceof JsonRpcError
        ? {
            code: error.code,
            message: error.message,
            ...(error.data && { data: error.data }),
          }
        : {
            code: MCP_ERROR_CODES.INTERNAL_ERROR,
            message: 'Internal error',
          },
  };

  // a stream that has started can only be ended
  if (!reply.raw.headersSent) {
    reply.raw.statusCode = statusCode;
    reply.raw.setHeader('content-type', 'application/json');
    reply.raw.write(JSON.stringify(errorResponse));
  }
  await endStream(reply, closing);
}

/**
 * creates handler for POST /mcp requests to process json-rpc messages
 * @description processes all json-rpc requests including initialization and session-based operations
 * @param mcpServer the mcp server instance for message handling
 * @param resolveUserId function to resolve user identifier from request context
 * @param closing aborted once the http server stops taking requests
 * @returns route handler method for request processing
 */
function createMcpPostHandler(
  mcpServer: McpServer,
  resolveUserId: ResolveUserId,
  closing: AbortSignal,
): RouteHandlerMethod {
  // NOTE: POST is for all requests
  return async (request, reply): Promise<void> => {
    try {
      if (isStatelessExchange(request)) {
        return await handleStatelessPost({
          request,
          reply,
          mcpServer,
          resolveUserId,
          closing,
        });
      }

      const context = await extractConnectionContext(
        request,
        reply,
        resolveUserId,
      );

      // validate session existence before header validation so that
      // terminated or invalid sessions return 404 rather than 406/415
      await mcpServer.validateSession(context);

      validateOrigin(request);
      validateAcceptHeader(request, ['application/json', 'text/event-stream']);
      validateContentType(request);
      validateProtocolVersion(context.protocolVersion);

      // parse and validate the json-rpc message
      const message = validateJsonRpcMessage(request.body);
      const wantsStream =
        message.id !== undefined &&
        request.headers.accept?.includes('text/event-stream');

      if (!wantsStream) {
        return await handleJsonResponse({ mcpServer, message, context, reply });
      }

      // validation passed - now hijack the response for streaming
      reply.hijack();

      // NOTE: headers must be set after validation as they differ on failure
      reply.raw.setHeader('content-type', 'text/event-stream');
      reply.raw.setHeader('cache-control', 'no-cache, no-transform');
      reply.raw.setHeader('connection', 'keep-alive');

      // handle message with callback to set session ID header on initialization
      await mcpServer.handleMessage(message, context, {
        onInitialize: (session) => {
          // set session ID header so client can use it for subsequent requests
          reply.raw.setHeader('Mcp-Session-Id', session.id);
        },
      });

      // close the connection when the request has completed
      await endStream(reply, closing);
    } catch (error) {
      if (reply.sent) {
        await sendHijackedError(reply, error, closing);
      } else {
        return handleError({ request, reply, error });
      }
    }
  };
}

/**
 * handles errors from mcp route handlers with appropriate http responses
 * @param params error handling parameters
 * @param params.request the fastify request object
 * @param params.reply the fastify reply object
 * @param params.error the error to handle (HTTPError, JsonRpcError, or unknown)
 * @returns fastify reply with error response
 */
function handleError(params: {
  request: FastifyRequest;
  reply: FastifyReply;
  error: unknown;
}): FastifyReply {
  const { request, reply, error } = params;

  if (error instanceof HTTPError) {
    return reply.code(error.code).headers(error.headers).send(error.body);
  }
  if (error instanceof JsonRpcError) {
    return reply
      .code(MCP_ERROR_TO_HTTP_STATUS[error.code] ?? HTTP_BAD_REQUEST)
      .send({
        jsonrpc: '2.0',
        id: null,
        error: {
          code: error.code,
          message: error.message,
        },
      });
  }
  if (
    error instanceof Error &&
    error.message.includes('Invalid JSON-RPC message')
  ) {
    // validation error from validateJsonRpcMessage - the JSON parsed successfully
    // but does not conform to the JSON-RPC 2.0 structure (e.g. missing "jsonrpc" field),
    // so this is an Invalid Request (-32600), not a Parse Error (-32700)
    return reply.code(HTTP_BAD_REQUEST).send({
      jsonrpc: '2.0',
      id: null,
      error: {
        code: MCP_ERROR_CODES.INVALID_REQUEST,
        message: error.message,
      },
    });
  }
  request.log.error({
    error: jsonifyError(error),
    url: request.url,
    method: request.method,
    headers: request.headers,
  });

  return reply.code(HTTP_BAD_REQUEST).send({
    error: 'Internal Server Error',
    message:
      'An unexpected error occurred processing the MCP request. Check server logs for details.',
  });
}
