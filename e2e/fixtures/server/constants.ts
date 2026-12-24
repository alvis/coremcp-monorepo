/** what the test server announces, for the server itself and for assertions */

/** server application info for test assertions */
export const TEST_SERVER_INFO = {
  name: 'coremcp-test-server',
  version: '1.0.0',
};

/** list of tool names available in the test server */
export const TEST_TOOLS = [
  'echo',
  'add',
  'get-image',
  'slow-operation',
  'structured-output',
  'trigger-sampling',
  'trigger-elicitation',
  'trigger-elicitation-url',
  'trigger-ping',
  'trigger-roots-list',
  'trigger-list-changed',
  'trigger-resource-updated',
  'trigger-log',
  'trigger-internal-error',
  'task-operation',
  'task-failing',
];

/** list of prompt names available in the test server */
export const TEST_PROMPTS = [
  'simple-prompt',
  'greeting-prompt',
  'styled-prompt',
  'complex_prompt',
];

/** list of resource URIs available in the test server */
export const TEST_RESOURCES = Array.from(
  { length: 100 },
  (_, i) => `test://static/resource/${i + 1}`,
);

/** list of resource template URI patterns */
export const TEST_RESOURCE_TEMPLATES = [
  'test://text/{id}',
  'test://binary/{id}',
];

/** 1x1 red pixel PNG image encoded as base64 */
export const RED_PIXEL_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
