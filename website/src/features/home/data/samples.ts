/** the code samples on the homepage, shortened from the ones in the docs */
export const samples = {
  server: `import { McpServer } from '@coremcp/server';
import { HTTPTransport } from '@coremcp/server-fastify';

const mcpServer = new McpServer({
  serverInfo: { name: 'greeter', version: '1.0.0' },
  tools: [
    {
      name: 'greet',
      description: 'Say hello to someone',
      inputSchema: {
        type: 'object',
        properties: { who: { type: 'string' } },
        required: ['who'],
      },
    },
  ],
  handlers: {
    callTool: async ({ arguments: args }) => ({
      content: [{ type: 'text', text: \`Hello, \${args?.who}!\` }],
    }),
  },
});

await new HTTPTransport({ mcpServer, port: 3000 }).start();`,
  listTools: `const mcpServer = new McpServer({
  serverInfo: { name: 'company-tools', version: '1.0.0' },
  tools,
  handlers: {
    // each caller only sees the tools they may use
    listTools: async (_, { session }) => ({
      tools: session.tools.filter((tool) =>
        mayUse(session.userId, tool),
      ),
    }),
  },
});`,
  callTool: `const mcpServer = new McpServer({
  serverInfo: { name: 'company-tools', version: '1.0.0' },
  tools,
  handlers: {
    // refuse it, or write it down and run it
    callTool: async (call, { session, abort }) => {
      if (!mayUse(session.userId, call)) {
        throw new Error(\`No tool called \${call.name}\`);
      }
      await audit(session.userId, call.name);

      return run(call, abort);
    },
  },
});`,
  sessionStore: `export class DatabaseStore extends SessionStore {
  capabilities = { push: false };

  async get(id?: string) {
    return id ? db.load(id) : null;
  }

  async set(session: SessionData) {
    await db.save(session.id, session);
  }

  async drop(id: string) {
    await db.remove(id);
  }

  // and three for the log
}`,
  auth: `await new HTTPTransport({
  mcpServer,
  port: 3000,
  baseUrl: 'https://tools.example.com',
  auth: {
    mode: 'external',
    requiredScopes: ['tools'],
    config: {
      issuer: 'https://login.example.com',
      clientCredentials: {
        clientId: 'company-tools',
        clientSecret: process.env.CLIENT_SECRET!,
      },
    },
  },
}).start();`,
  onElicitation: `const client = new McpClient({
  name: 'my-agent',
  version: '1.0.0',
  // a tool asks the person something
  onElicitation: async ({ message }) => askThePerson(message),
});`,
  onListChange: `const client = new McpClient({
  name: 'my-agent',
  version: '1.0.0',
  // a server changed what it offers
  onListChange: ({ connector, changeType }) =>
    refresh(connector.info.name, changeType),
});`,
  gateway: `const tools = new McpClient({ name: 'gateway', version: '1.0.0' });
await tools.connect(billing); // speaks 2024-11-05
await tools.connect(deploy);  // speaks 2026-07-28

const mcpServer = new McpServer({
  serverInfo: { name: 'gateway', version: '1.0.0' },
  handlers: {
    listTools: async (_, { session }) => ({
      tools: allowed(session.userId, await tools.listTools()),
    }),
    callTool: async (call, { session }) => {
      check(session.userId, call); // may they use it?
      return tools.callTool(
        ownerOf(call), call.name, call.arguments,
      );
    },
  },
});

await new HTTPTransport({ mcpServer, port: 8080, auth }).start();`,
} as const;
