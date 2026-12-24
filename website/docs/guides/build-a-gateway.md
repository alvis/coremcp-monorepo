---
title: Build a gateway
description: One address for every tool in the company, whatever version it speaks.
---

A gateway is a client and a server in one program. The client connects to your tools. The server is what agents see. In between, you decide who may use what.

```js title="gateway.js"
import { McpClient } from '@coremcp/client';
import { StdioConnector } from '@coremcp/client-stdio';
import { McpServer } from '@coremcp/server';
import { HTTPTransport } from '@coremcp/server-fastify';

const tools = new McpClient({ name: 'gateway', version: '1.0.0' });

for (const [name, file] of Object.entries(servers)) {
  await tools.connect(
    (params) =>
      new StdioConnector({ ...params, name, command: 'node', args: [file] }),
  );
}

const mcpServer = new McpServer({
  serverInfo: { name: 'gateway', version: '1.0.0' },
  tools: [],
  handlers: {
    listTools: async (_, { session }) => {
      const all = await tools.listTools();

      return {
        tools: all
          .filter((tool) => mayUse(session.userId, tool))
          .map(({ serverName, ...tool }) => tool),
      };
    },
    callTool: async (call, { session }) => {
      const all = await tools.listTools();
      const tool = all.find(({ name }) => name === call.name);
      if (!tool || !mayUse(session.userId, tool)) {
        throw new Error(`No tool called ${call.name}`);
      }
      await audit(session.userId, call.name);

      return tools.callTool(tool.serverName, call.name, call.arguments);
    },
  },
});

await new HTTPTransport({ mcpServer, port: 3000 }).start();
```

`servers`, `mayUse` and `audit` are yours: the list of programs, your rules, and where you write things down.

## What this does

- Agents from version 2025-03-26 on connect to one address. Older agents can start the gateway as a program, with the [stdio transport](../quick-start.md#3-or-run-it-on-your-own-machine).
- Each person sees only the tools that `mayUse` allows, and can’t call the others by guessing a name.
- Every call is written down before it is made.

:::tip[Tools that ask questions]

This gateway passes calls and results. To pass questions too, add the part in [Pass questions across](./pass-questions-across.md).

:::
