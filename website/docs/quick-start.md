---
title: Quick start
description: Write a server with one tool, serve it over HTTP, and call it from a client.
---

You need Node.js 22.13 or later.

## 1. Install

```bash title="Terminal"
npm install @coremcp/server @coremcp/server-fastify
```

## 2. Write the server

A tool is a description and a name. One handler, `callTool`, receives every call.

```ts title="server.ts"
import { McpServer } from '@coremcp/server';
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
      content: [{ type: 'text', text: `Hello, ${args?.who}!` }],
    }),
  },
});

await new HTTPTransport({ mcpServer, port: 3000 }).start();
```

The server now answers at `http://localhost:3000/mcp`. Clients from all five versions can use it, and there is a health check at `/health`.

## 3. Or run it on your own machine

Desktop agents often start a server as a program instead of calling an address. Change the transport and keep everything else.

```ts title="server.ts"
import { McpStdioServerTransport } from '@coremcp/server-stdio';

await new McpStdioServerTransport({ mcpServer }).start();
```

## 4. Call it

The client starts the program from step 3, works out which version it speaks, and calls the tool.

```ts title="client.ts"
import { McpClient } from '@coremcp/client';
import { StdioConnector } from '@coremcp/client-stdio';

const client = new McpClient({ name: 'my-agent', version: '1.0.0' });

await client.connect(
  (params) =>
    new StdioConnector({
      ...params,
      name: 'greeter',
      command: 'node',
      args: ['server.js'],
    }),
);

const tools = await client.listTools();
const result = await client.callTool('greeter', 'greet', { who: 'Ada' });
```

:::tip[Before you open it to the internet]

Without `auth`, anyone who can reach the address can call your tools. Read [Sign-in](./guides/sign-in.md) first.

:::
