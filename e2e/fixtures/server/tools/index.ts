/** tools of the test server */

import { JsonRpcError, MCP_ERROR_CODES } from '@coremcp/protocol';

import { basicTools } from './basic';
import { clientRequestTools } from './client-requests';
import { notificationTools } from './notifications';
import { taskTools } from './tasks';

import type { CallTool } from '@coremcp/server';

export { tools } from './definitions';

/** implementation of every tool by its name */
const implementations = new Map<string, CallTool>(
  Object.entries({
    ...basicTools,
    ...clientRequestTools,
    ...notificationTools,
    ...taskTools,
  }),
);

/**
 * handles tool execution requests for the test server
 * @param params request parameters
 * @param context request context with session
 * @returns tool execution result with content
 * @throws {JsonRpcError} when the tool name is not recognized
 */
export const callTool: CallTool = async (params, context) => {
  const implementation = implementations.get(params.name);

  if (!implementation) {
    throw new JsonRpcError({
      code: MCP_ERROR_CODES.INVALID_PARAMS,
      message: `Unknown tool: ${params.name}`,
    });
  }

  return implementation(params, context);
};
