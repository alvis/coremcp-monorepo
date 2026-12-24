/**
 * tools that behave differently for clients without a session
 *
 * such clients are asked for input through the result of a call, and hear
 * about changes on their subscriptions/listen stream.
 */

import { STATELESS_PROTOCOL_VERSIONS } from '@coremcp/protocol';

import type { CallToolResult, InputRequest } from '@coremcp/protocol';
import type { CallTool, ListName, McpServer } from '@coremcp/server';

/** requests asking a client for input, by the tool that sends them */
const INPUT_REQUESTS: Readonly<Record<string, InputRequest>> = {
  'trigger-sampling': {
    method: 'sampling/createMessage',
    params: {
      messages: [{ role: 'user', content: { type: 'text', text: 'Hello' } }],
      maxTokens: 100,
    },
  },
  'trigger-elicitation': {
    method: 'elicitation/create',
    params: {
      mode: 'form',
      message: 'Please provide input',
      requestedSchema: {
        type: 'object',
        properties: { value: { type: 'string' } },
        required: ['value'],
      },
    },
  },
  'trigger-roots-list': { method: 'roots/list' },
};

/** state expected back with the answer to an input request */
const REQUEST_STATE = 'waiting-for-input';

/**
 * lets a tool handler serve clients without a session as well
 * @param callTool handler written for clients with a session
 * @param getServer returns the server changes are published through
 * @returns handler for both kinds of client
 */
export function withStatelessTools(
  callTool: CallTool,
  getServer: () => McpServer,
): CallTool {
  return async (params, context) => {
    const { protocolVersion } = context.session;
    const { name, arguments: args = {}, inputResponses, requestState } = params;

    if (
      !(STATELESS_PROTOCOL_VERSIONS as readonly string[]).includes(
        protocolVersion,
      )
    ) {
      return callTool(params, context);
    }

    const inputRequest = INPUT_REQUESTS[name];

    if (inputRequest) {
      return inputResponses?.input && requestState === REQUEST_STATE
        ? createText(`Input received: ${JSON.stringify(inputResponses.input)}`)
        : {
            resultType: 'input_required',
            requestState: REQUEST_STATE,
            inputRequests: { input: inputRequest },
          };
    }

    if (name === 'trigger-list-changed') {
      const list = (args.target ?? 'tools') as ListName;
      await getServer().notifyListChanged(list);

      return createText(`Published a change of ${list}`);
    }

    if (name === 'trigger-resource-updated') {
      const uri = String(args.uri ?? 'test://text/1');
      await getServer().notifyResourceUpdate(uri);

      return createText(`Published a change of ${uri}`);
    }

    return callTool(params, context);
  };
}

/**
 * creates a tool result made of one text
 * @param text text to return
 * @returns finished tool result
 */
function createText(text: string): CallToolResult {
  return { content: [{ type: 'text', text }] };
}
