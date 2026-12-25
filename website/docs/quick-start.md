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

```ts title="greeter.ts"
import { McpServer } from '@coremcp/server';

export const mcpServer = new McpServer({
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
```

The server doesn’t know yet how clients will reach it. That goes in a file of its own, so the same server can be reached in more than one way.

## 3. Serve it over HTTP

```ts title="server.ts"
import { HTTPTransport } from '@coremcp/server-fastify';

import { mcpServer } from './greeter.ts';

await new HTTPTransport({ mcpServer, port: 3000 }).start();
```

Start it:

```bash title="Terminal"
node server.ts
```

The server now answers at `http://localhost:3000/mcp`. Open `http://localhost:3000/health` in a browser to see that it is up. Clients from version 2025-03-26 on can use the address. Clients from 2024-11-05 connect as in step 4, because this way of using HTTP came later.

## 4. Call it from a client

On your own machine, a client usually starts the server as a program instead of calling an address. Give it a second file to start:

```ts title="server-stdio.ts"
import { McpStdioServerTransport } from '@coremcp/server-stdio';

import { mcpServer } from './greeter.ts';

await new McpStdioServerTransport({ mcpServer }).start();
```

The client starts that program, works out which version it speaks, and calls the tool.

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
      args: ['server-stdio.ts'],
    }),
);

const result = await client.callTool('greeter', 'greet', { who: 'Ada' });
console.log(result.content);

await client.disconnectAll();
```

Run it in a second terminal, in the same folder. The server from step 3 can keep running.

```bash title="Terminal"
node client.ts
```

The last line it prints is the answer:

```text title="Output"
[ { type: 'text', text: 'Hello, Ada!' } ]
```

You can ignore the lines about an “unknown format” above it.

:::tip[Before you open it to the internet]

Without `auth`, anyone who can reach the address can call your tools. Read [Sign-in](./guides/sign-in.md) first.

:::
