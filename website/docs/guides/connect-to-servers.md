---
title: Connect to servers
description: One client for many servers, near or far, old or new.
---

A client holds a connection to each server. A connector says how to reach one. Core MCP asks the server which version it speaks, so you don’t have to know.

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

const tools = await client.listTools();
const result = await client.callTool('greeter', 'greet', { who: 'Ada' });
```

`listTools` returns the tools of every server you connected. Each one carries a `serverName`, which you pass back to `callTool`.

## Two ways to connect

| Connector          | Reaches                                                           |
| ------------------ | ----------------------------------------------------------------- |
| `StdioConnector`   | a program on the same machine. It starts the program and stops it |
| `HttpMcpConnector` | a server at an address, with your own headers or OAuth            |

## Answer what servers ask

Servers can ask your side for things, such as an answer from the person. You choose which of these you support by passing a function.

```ts title="client.ts"
import { McpClient } from '@coremcp/client';

const client = new McpClient({
  name: 'my-agent',
  version: '1.0.0',
  // a tool asks the person something
  onElicitation: async ({ message }) => askThePerson(message),
  // a tool borrows your model
  onSampling: async ({ messages }) => askTheModel(messages),
  // a server changed what it offers
  onListChange: ({ connector, changeType }) =>
    refresh(connector.info.name, changeType),
  onProgress: ({ progress, total }) => showProgress(progress, total),
});
```

:::tip[Choose the version yourself]

If you already know what a server speaks, set `protocol: 'session'` or `protocol: 'stateless'` on its connector. The default, `'auto'`, finds out.

:::
