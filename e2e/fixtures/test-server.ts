/**
 * provides a fully-featured MCP server for testing all MCP features
 *
 * its tools, prompts, resources and tasks live in ./server.
 */

import { McpServer } from '@coremcp/server';

import { complete } from './server/completion';
import { TEST_SERVER_INFO } from './server/constants';
import { listPrompts, listResources, listTools } from './server/pagination';
import { getPrompt, prompts } from './server/prompts';
import {
  readResource,
  resources,
  resourceTemplates,
  subscribe,
  unsubscribe,
} from './server/resources';
import {
  cancelTask,
  getTask,
  getTaskResult,
  listTasks,
} from './server/task-handlers';
import { callTool, tools } from './server/tools';
import { withStatelessTools } from './server/tools/stateless';

import type { Log } from '@coremcp/core';

export {
  TEST_PROMPTS,
  TEST_RESOURCES,
  TEST_RESOURCE_TEMPLATES,
  TEST_SERVER_INFO,
  TEST_TOOLS,
} from './server/constants';

/**
 * creates a comprehensive MCP server instance for E2E testing
 * @param log optional logger for server operations
 * @returns configured MCP server with tools, prompts, resources, and handlers
 */
export function createTestMcpServer(log?: Log): McpServer {
  const server: McpServer = new McpServer({
    serverInfo: TEST_SERVER_INFO,
    log,
    instructions:
      'This is a comprehensive test server for E2E testing. It provides tools for basic operations, prompts for message generation, and resources for data retrieval.',
    tools,
    prompts,
    resources,
    resourceTemplates,
    handlers: {
      callTool: withStatelessTools(callTool, () => server),
      getPrompt,
      readResource,
      subscribe,
      unsubscribe,
      complete,
      listTools,
      listResources,
      listPrompts,
      getTask,
      getTaskResult,
      listTasks,
      cancelTask,
    },
  });

  return server;
}
