import { jsonifyError } from '@coremcp/core';
import { MCP_ERROR_CODES } from '@coremcp/protocol';

import type { Log } from '@coremcp/core';
import type {
  CreateTaskResult,
  CreateMessageRequest,
  CreateMessageResult,
  ElicitRequest,
  ElicitResult,
  JsonRpcErrorData,
  JsonRpcResultData,
  ListRootsResult,
  McpServerRequest,
  Root,
} from '@coremcp/protocol';

/** callback for handling elicitation requests from server */
export type ElicitationCallback = (
  request: ElicitRequest['params'],
) => Promise<ElicitResult | CreateTaskResult>;

/** callback for handling sampling requests from server */
export type SamplingCallback = (
  request: CreateMessageRequest['params'],
) => Promise<CreateMessageResult | CreateTaskResult>;

/** dependencies needed for server request handler */
export interface CreateServerRequestHandlerParams {
  /** handles elicitation requests from servers */
  onElicitation?: ElicitationCallback;
  /** handles sampling requests from servers */
  onSampling?: SamplingCallback;
  /** root directories exposed to servers */
  roots: Root[];
  /** optional logger for debugging */
  log?: Log;
}

/**
 * creates a handler for server-to-client requests
 * @param params dependencies required for handling requests
 * @returns handler function for processing server requests
 */
export function createServerRequestHandler(
  params: CreateServerRequestHandlerParams,
): (
  request: McpServerRequest,
) => Promise<{ result: JsonRpcResultData } | { error: JsonRpcErrorData }> {
  const { onElicitation, onSampling, roots, log } = params;

  return async (request: McpServerRequest) => {
    try {
      switch (request.method) {
        case 'sampling/createMessage': {
          if (!onSampling) {
            throw new Error('Sampling callback not configured');
          }

          const result = await onSampling(request.params);

          return { result };
        }

        case 'elicitation/create': {
          if (!onElicitation) {
            throw new Error('Elicitation callback not configured');
          }

          const result = await onElicitation(request.params);

          return { result };
        }

        case 'roots/list': {
          const result: ListRootsResult = {
            roots,
          };

          return { result };
        }

        default: {
          const unknownRequest = request as McpServerRequest;

          return {
            error: {
              code: MCP_ERROR_CODES.METHOD_NOT_FOUND,
              message: `Method not found: ${unknownRequest.method}`,
              data: { request },
            },
          };
        }
      }
    } catch (error) {
      log?.('error', 'Error handling server request', {
        method: request.method,
        error: jsonifyError(error),
      });

      return {
        error: {
          code: MCP_ERROR_CODES.INTERNAL_ERROR,
          message: error instanceof Error ? error.message : 'Internal error',
        },
      };
    }
  };
}
