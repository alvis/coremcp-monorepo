/** tools announced by the test server */

import type { JsonifibleObject, JsonSchema, Tool } from '@coremcp/protocol';

/** definitions of all tools, in the order they are listed */
export const tools: Tool[] = [
  {
    name: 'echo',
    description: 'Echoes back the provided text',
    inputSchema: describeArguments(
      {
        text: {
          type: 'string',
          description: 'Text to echo back',
        },
      },
      ['text'],
    ),
  },
  {
    name: 'add',
    description: 'Adds two numbers together and returns the sum',
    inputSchema: describeArguments(
      {
        a: {
          type: 'number',
          description: 'First number to add',
        },
        b: {
          type: 'number',
          description: 'Second number to add',
        },
      },
      ['a', 'b'],
    ),
  },
  {
    name: 'get-image',
    description: 'Returns a small base64 PNG image for testing binary content',
    inputSchema: describeArguments({}),
  },
  {
    name: 'slow-operation',
    description:
      'Waits for specified duration then returns (for testing timeouts)',
    inputSchema: describeArguments(
      {
        duration: {
          type: 'number',
          description: 'Duration to wait in seconds',
        },
        noTotal: {
          type: 'boolean',
          description:
            'When true, progress notifications are emitted without the total field',
        },
      },
      ['duration'],
    ),
  },
  {
    name: 'structured-output',
    description:
      'Returns both content and structuredContent for testing TOOL-004',
    inputSchema: describeArguments({
      itemCount: {
        type: 'number',
        description: 'Number of items to include in structured output',
      },
    }),
    outputSchema: {
      type: 'object',
      properties: {
        itemsProcessed: { type: 'number' },
        status: { type: 'string' },
        results: { type: 'array', items: { type: 'string' } },
      },
      required: ['itemsProcessed', 'status', 'results'],
    },
  },
  {
    name: 'trigger-sampling',
    description:
      'Triggers a sampling/createMessage request from server to client for SAMPLING tests',
    inputSchema: describeArguments({
      prompt: {
        type: 'string',
        description: 'Prompt text to send in sampling request',
      },
      maxTokens: {
        type: 'number',
        description: 'Maximum tokens for sampling',
      },
      modelPreferences: {
        type: 'object',
        description: 'Server preferences for LLM model selection',
        properties: {},
        required: [],
      },
      tools: {
        type: 'array',
        description: 'Tools the model may use during generation',
        items: { type: 'object', properties: {}, required: [] },
      },
      toolChoice: {
        type: 'object',
        description: 'Controls how the model uses tools',
        properties: {},
        required: [],
      },
    }),
  },
  {
    name: 'trigger-elicitation',
    description:
      'Triggers an elicitation/create request from server to client for ELICITATION tests',
    inputSchema: describeArguments({
      message: {
        type: 'string',
        description: 'Message to display for elicitation',
      },
    }),
  },
  {
    name: 'trigger-elicitation-url',
    description:
      'Triggers a URL mode elicitation/create request from server to client for ELICITATION-002 tests',
    inputSchema: describeArguments(
      {
        url: {
          type: 'string',
          description: 'URL the user should open for out-of-band elicitation',
        },
        description: {
          type: 'string',
          description: 'Optional description of what the URL is for',
        },
      },
      ['url'],
    ),
  },
  {
    name: 'trigger-ping',
    description:
      'Triggers a ping request from server to client for PING-002 tests',
    inputSchema: describeArguments({}),
  },
  {
    name: 'trigger-roots-list',
    description:
      'Triggers a roots/list request from server to client for ROOTS-001 tests',
    inputSchema: describeArguments({}),
  },
  {
    name: 'trigger-list-changed',
    description:
      'Emits list_changed notifications for resources, prompts, or tools',
    inputSchema: describeArguments(
      {
        target: {
          type: 'string',
          description:
            'Which list_changed to emit: resources, prompts, or tools',
        },
      },
      ['target'],
    ),
  },
  {
    name: 'trigger-resource-updated',
    description:
      'Emits a notifications/resources/updated notification for RESOURCE-005 subscribe cycle tests',
    inputSchema: describeArguments(
      {
        uri: {
          type: 'string',
          description: 'URI of the resource that was updated',
        },
      },
      ['uri'],
    ),
  },
  {
    name: 'trigger-log',
    description:
      'Emits a notifications/message log notification for LOGGING-002 tests',
    inputSchema: describeArguments(
      {
        level: {
          type: 'string',
          description: 'Log level (debug, info, warning, error)',
        },
        data: {
          description: 'Log message data (any JSON value)',
        },
        logger: {
          type: 'string',
          description: 'Logger name',
        },
      },
      ['level', 'data'],
    ),
  },
  {
    name: 'trigger-internal-error',
    description: 'Triggers an internal server error',
    inputSchema: describeArguments({}),
  },
  {
    name: 'task-operation',
    description: 'Async task tool with optional task support for TASK tests',
    inputSchema: describeArguments({
      input: {
        type: 'string',
        description: 'Input data for the task',
      },
      triggerSampling: {
        type: 'boolean',
        description:
          'When true, triggers a sampling/createMessage request with related-task metadata during task execution',
      },
      triggerElicitation: {
        type: 'boolean',
        description:
          'When true, triggers an elicitation/create request with related-task metadata during task execution',
      },
    }),
    execution: { taskSupport: 'optional' },
  },
  {
    name: 'task-failing',
    description:
      'Creates a task that transitions to failed status for TASK-011 tests',
    inputSchema: describeArguments({
      reason: {
        type: 'string',
        description: 'Failure reason',
      },
    }),
    execution: { taskSupport: 'optional' },
  },
];

/**
 * describes the arguments a tool takes, refusing any other
 * @param properties schema of each argument
 * @param required names of the arguments that must be given
 * @returns input schema of the tool
 */
function describeArguments(
  properties: JsonifibleObject,
  required: string[] = [],
): JsonSchema {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  } as JsonifibleObject as JsonSchema;
}
