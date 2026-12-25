---
title: Quick start
description: Write a server with one tool, serve it over HTTP, and call it from a client.
---

You need Git and Node.js 22.18, 24, or 26 and later, which runs TypeScript files as they are.

## 1. Install

Build the packages from the GitHub repository. This takes a minute or two.

```bash title="Terminal"
git clone --depth 1 https://github.com/alvis/coremcp-monorepo.git
cd coremcp-monorepo
npx --yes pnpm install
npx pnpm --filter "./packages/*" run build
npx pnpm --filter "./packages/*" pack --pack-destination ../coremcp-packages
cd ..
```

Then install them into a new project next to it:

```bash title="Terminal"
mkdir greeter
cd greeter
npm init -y
npm pkg set type=module
npm install ../coremcp-packages/*.tgz
```

On Windows, run these commands in Git Bash or WSL.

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

Start it:

```bash title="Terminal"
node server.ts
```

The server now answers at `http://localhost:3000/mcp`, and there is a health check at `/health`. Clients from version 2025-03-26 on can use the address. Clients from 2024-11-05 connect as in step 3, because this way of using HTTP came later.

## 3. Or run it on your own machine

Desktop agents often start a server as a program instead of calling an address. Change the transport and keep everything else: replace the `HTTPTransport` import and the last line of `server.ts`.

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
      args: ['server.ts'],
    }),
);

const tools = await client.listTools();
const result = await client.callTool('greeter', 'greet', { who: 'Ada' });
console.log(tools, result);

await client.disconnectAll();
```

```bash title="Terminal"
node client.ts
```

:::tip[Before you open it to the internet]

Without `auth`, anyone who can reach the address can call your tools. Read [Sign-in](./guides/sign-in.md) first.

:::
