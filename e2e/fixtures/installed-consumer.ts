/**
 * calls a tool the way an installed client and server would
 *
 * usage: node consumer.js <http|stdio> <session|stateless>
 *
 * prints the negotiated version and the answer as JSON, on the last line.
 * this file is copied next to the installed packages with its types removed,
 * so it must not import other files of the repository.
 */

import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

import { HttpMcpConnector } from '@coremcp/client-http';
import { StdioConnector } from '@coremcp/client-stdio';
import { McpServer } from '@coremcp/server';
import { HTTPTransport } from '@coremcp/server-fastify';
import { McpStdioServerTransport } from '@coremcp/server-stdio';

import type { AddressInfo } from 'node:net';

import type { McpConnector } from '@coremcp/client';

const [, , mode, protocol = 'auto'] = process.argv;

const options = {
  name: 'installed-server',
  clientInfo: { name: 'installed-client', version: '1.0.0' },
  capabilities: {},
  protocol: protocol as 'auto' | 'session' | 'stateless',
};

const mcpServer = new McpServer({
  serverInfo: { name: 'installed-server', version: '1.0.0' },
  tools: [
    {
      name: 'echo',
      description: 'returns the given arguments',
      inputSchema: {
        type: 'object',
        properties: { text: { type: 'string' } },
        required: ['text'],
      },
    },
  ],
  handlers: {
    callTool: async (params) => ({
      content: [{ type: 'text', text: JSON.stringify(params.arguments) }],
    }),
  },
});

if (mode === 'serve-stdio') {
  await new McpStdioServerTransport({ mcpServer, log: ignore }).start();
} else if (mode === 'http') {
  const port = await getAvailablePort();
  const server = new HTTPTransport({
    mcpServer,
    port,
    log: ignore,
    auth: { mode: 'anonymous' },
  });
  await server.start();
  await exchange(createHttpConnector(port));

  // the process only ends by itself once every connection is closed
  await server.stop();
} else {
  await exchange(createStdioConnector());
}

/**
 * calls the echo tool and prints what came back
 * @param connector connector of the transport under test
 */
async function exchange(connector: McpConnector): Promise<void> {
  const { protocolVersion } = await connector.connect();
  const result = await connector.callTool('echo', { text: 'hello' });
  await connector.disconnect();

  process.stdout.write(`\n${JSON.stringify({ protocolVersion, result })}\n`);
}

/**
 * prepares a client for the http server in this process
 * @param port port the server listens on
 * @returns connector for the server
 */
function createHttpConnector(port: number): McpConnector {
  return new HttpMcpConnector({
    ...options,
    url: `http://localhost:${port}/mcp`,
    oauth: {
      onAuth: async () => {
        throw new Error('an anonymous server must not ask for authorization');
      },
      tokenStore: {
        getAccessToken: async () => null,
        getRefreshToken: async () => null,
        getTokenExpiration: async () => null,
        setTokens: ignore,
        clearTokens: ignore,
      },
      redirectUri: `http://localhost:${port}/callback`,
    },
  });
}

/**
 * prepares a server in a process of its own
 * @returns connector that starts the server
 */
function createStdioConnector(): McpConnector {
  return new StdioConnector({
    ...options,
    command: process.execPath,
    args: [fileURLToPath(import.meta.url), 'serve-stdio'],
  });
}

/**
 * finds a port nobody listens on
 * @returns port number that was free a moment ago
 */
async function getAvailablePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise((resolve) => probe.close(resolve));

  return port;
}

/** drops log entries and tokens nobody looks at */
async function ignore(): Promise<void> {
  // nothing to keep
}
