/** prompts of the test server */

import { JsonRpcError, MCP_ERROR_CODES } from '@coremcp/protocol';

import { extractString } from './arguments';
import { TEST_PROMPTS } from './constants';

import type { GetPromptResult, Prompt } from '@coremcp/protocol';
import type { GetPrompt } from '@coremcp/server';

import type { Arguments } from './arguments';

/** message of the styled prompt, by its style and format */
const STYLED_MESSAGES: Readonly<
  Record<string, { short: string; long: string }>
> = {
  formal: {
    short: 'Good day. How may I assist you?',
    long: 'Good day. I trust this message finds you well. Please allow me to assist you with your inquiry.',
  },
  casual: {
    short: 'Hey! What can I help with?',
    long: 'Hey there! Hope you are doing great. Feel free to ask me anything you need help with.',
  },
  friendly: {
    short: 'Hi friend! How can I help?',
    long: 'Hi friend! It is wonderful to hear from you. I am here to help with whatever you need.',
  },
};

/** prompts announced by the test server */
export const prompts: Prompt[] = [
  {
    name: 'simple-prompt',
    description: 'A simple prompt with no arguments',
  },
  {
    name: 'greeting-prompt',
    description: 'Generates a greeting message for the specified name',
    arguments: [
      {
        name: 'name',
        description: 'Name of the person to greet',
        required: true,
      },
    ],
  },
  {
    name: 'styled-prompt',
    description: 'Generates a styled message with customizable format',
    arguments: [
      {
        name: 'style',
        description: 'Style of the message (formal, casual, friendly)',
        required: true,
      },
      {
        name: 'format',
        description: 'Optional format (short, long)',
        required: false,
      },
    ],
  },
  {
    name: 'complex_prompt',
    description:
      'Generates a complex message with temperature and style controls',
    arguments: [
      {
        name: 'temperature',
        description: 'Temperature setting (high, hot, humid, low, mild, warm)',
        required: true,
      },
      {
        name: 'style',
        description: 'Optional output style (formal, casual, friendly)',
        required: false,
      },
    ],
  },
];

/** prompt generators by prompt name */
const generators = new Map<string, (args: Arguments) => GetPromptResult>([
  [
    'simple-prompt',
    () =>
      createPrompt(
        'A simple test message',
        'This is a simple prompt message for testing purposes.',
      ),
  ],
  [
    'greeting-prompt',
    (args) => {
      const name = extractString(args, 'name', 'World');

      return createPrompt(
        `A greeting for ${name}`,
        `Hello, ${name}! Welcome to the test server.`,
      );
    },
  ],
  [
    'styled-prompt',
    (args) => {
      const style = extractString(args, 'style', 'casual');
      const format = extractString(args, 'format', 'short');
      const messages = STYLED_MESSAGES[style] ?? STYLED_MESSAGES.casual!;

      return createPrompt(
        `A ${style} message in ${format} format`,
        format === 'long' ? messages.long : messages.short,
      );
    },
  ],
  [
    'complex_prompt',
    (args) => {
      const temperature = extractString(args, 'temperature', 'mild');
      const style = extractString(args, 'style', 'casual');

      return createPrompt(
        `A complex prompt with temperature ${temperature} and style ${style}`,
        `Generate a ${style} response with temperature setting: ${temperature}.`,
      );
    },
  ],
]);

/**
 * handles prompt generation requests for the test server
 * @param params request parameters
 * @param params.name the prompt name to generate
 * @param params.arguments prompt-specific arguments
 * @returns generated prompt with messages
 * @throws {JsonRpcError} when the prompt name is not recognized
 */
export const getPrompt: GetPrompt = async ({ name, arguments: args }) => {
  const generate = generators.get(name);

  if (!generate) {
    throw new JsonRpcError({
      code: MCP_ERROR_CODES.INVALID_PARAMS,
      message: `Prompt not found: ${name}. Available prompts: ${TEST_PROMPTS.join(', ')}`,
    });
  }

  return generate(args);
};

/**
 * creates a prompt made of a single user message
 * @param description summary of the prompt
 * @param text text of the message
 * @returns generated prompt
 */
function createPrompt(description: string, text: string): GetPromptResult {
  return {
    description,
    messages: [{ role: 'user', content: { type: 'text', text } }],
  };
}
