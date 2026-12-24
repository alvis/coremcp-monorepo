/** tools that make the server send a request to its client */

import { randomUUID } from 'node:crypto';

import { JsonRpcError, MCP_ERROR_CODES } from '@coremcp/protocol';

import {
  extractArray,
  extractNumber,
  extractObject,
  extractString,
} from '../arguments';
import { sendServerRequest } from '../server-request';

import { createTextResult } from './result';

import type {
  CallToolResult,
  JsonifibleObject,
  JsonifibleValue,
} from '@coremcp/protocol';
import type { CallTool, RequestContext } from '@coremcp/server';

/** length limit of a sampled message unless the client asks for another */
const DEFAULT_MAX_TOKENS = 100;

/** implementations by tool name */
export const clientRequestTools: Record<string, CallTool> = {
  'trigger-sampling': async ({ arguments: args }, { session }) => {
    const optional = {
      modelPreferences: extractObject(args, 'modelPreferences'),
      tools: extractArray(args, 'tools'),
      toolChoice: extractObject(args, 'toolChoice'),
    };

    const result = await sendServerRequest(session, 'sampling/createMessage', {
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: extractString(args, 'prompt', 'Hello'),
          },
        },
      ],
      maxTokens: extractNumber(args, 'maxTokens', DEFAULT_MAX_TOKENS),
      ...(Object.fromEntries(
        Object.entries(optional).filter(([, value]) => value !== undefined),
      ) as Record<string, JsonifibleValue>),
    });

    return createTextResult(
      `Sampling result received: ${JSON.stringify(result)}`,
    );
  },
  'trigger-elicitation': async ({ arguments: args }, { session }) => {
    const result = await sendServerRequest(session, 'elicitation/create', {
      message: extractString(args, 'message', 'Please provide input'),
      requestedSchema: {
        type: 'object',
        properties: {
          value: {
            type: 'string',
            title: 'Value',
            description: 'A value to provide',
          },
        },
        required: ['value'],
      },
    });

    return createTextResult(
      `Elicitation result received: ${JSON.stringify(result)}`,
    );
  },
  'trigger-elicitation-url': elicitUrl,
  'trigger-ping': async (_params, { session }) => {
    await sendServerRequest(session, 'ping', {});

    return createTextResult('Ping sent and response received');
  },
  'trigger-roots-list': async (_params, { session }) => {
    // check client capabilities before sending server-to-client request
    if (!session.capabilities.client.roots) {
      throw new JsonRpcError({
        code: MCP_ERROR_CODES.INTERNAL_ERROR,
        message: 'Client does not support roots capability',
      });
    }

    const result = await sendServerRequest(session, 'roots/list', {});

    return createTextResult(`Roots received: ${JSON.stringify(result)}`);
  },
};

/**
 * asks the user to open a URL, and reports the elicitation as complete afterwards
 * @param params request parameters
 * @param context request context
 * @returns tool result with the answer of the client
 */
async function elicitUrl(
  params: Parameters<CallTool>[0],
  context: RequestContext,
): Promise<CallToolResult> {
  const { session } = context;
  const url = extractString(params.arguments, 'url', '');
  const description = extractString(params.arguments, 'description', '');
  const elicitationId = `elicit-${randomUUID()}`;

  const result = await sendServerRequest(session, 'elicitation/create', {
    mode: 'url',
    message: description || `Please open ${url}`,
    elicitationId,
    url,
  });

  await session.notify({
    method: 'notifications/elicitation/complete',
    params: {
      elicitationId,
      ...(typeof result === 'object' &&
        result !== null && { result: result as JsonifibleObject }),
    },
  });

  return createTextResult(
    `URL elicitation result received: ${JSON.stringify(result)}`,
  );
}
