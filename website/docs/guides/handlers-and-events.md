---
title: Handlers and events
description: Change one piece of Core MCP and keep the rest.
---

A handler answers a request. Core MCP has a working one for each method. When you pass your own, it takes over that method and nothing else changes.

```ts title="server.ts"
import { McpServer } from '@coremcp/server';

const mcpServer = new McpServer({
  serverInfo: { name: 'company-tools', version: '1.0.0' },
  tools,
  handlers: {
    // each caller only sees the tools they may use
    listTools: async (_, { session }) => ({
      tools: session.tools.filter((tool) => mayUse(session.userId, tool)),
    }),
    // hiding a tool does not block it, so check again before it runs
    callTool: async (call, { session, abort }) => {
      if (!mayUse(session.userId, call)) {
        throw new Error(`No tool called ${call.name}`);
      }
      await audit(session.userId, call.name);

      return run(call, abort);
    },
  },
  onSessionInitialized: async (sessionId, userId) => greet(userId),
  sessionIdGenerator: () => crypto.randomUUID(),
  cacheHint: { ttlMs: 60_000, cacheScope: 'private' },
  log: (level, message, meta) => console.error(level, message, meta),
});
```

## What a handler is told

| Value                     | What it is                                                                    |
| ------------------------- | ----------------------------------------------------------------------------- |
| `session.userId`          | Who is calling, as your [sign-in mode](./sign-in.md#choose-a-mode) reports it |
| `session.protocolVersion` | The version they speak                                                        |
| `session.clientInfo`      | The name and version of their app                                             |
| `session.notify()`        | Sends them a message while you work                                           |
| `abort`                   | Tells you when they stop waiting                                              |

## Server methods

| Group           | Handlers                                                                         |
| --------------- | -------------------------------------------------------------------------------- |
| Tools           | `listTools` `callTool`                                                           |
| Resources       | `listResources` `listResourceTemplates` `readResource` `subscribe` `unsubscribe` |
| Prompts         | `listPrompts` `getPrompt`                                                        |
| Tasks           | `getTask` `getTaskResult` `listTasks` `cancelTask`                               |
| Everything else | `initialize` `complete` `setLevel`                                               |

## Client events

The client has events instead. Give it a function, and it is called when a server asks for something or has news.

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

| Event                   | When it is called                                                       |
| ----------------------- | ----------------------------------------------------------------------- |
| `onElicitation`         | A tool asks the person a question, which the protocol calls elicitation |
| `onSampling`            | A tool wants to use your model                                          |
| `onListChange`          | A server added or removed tools, prompts or resources                   |
| `onResourceChange`      | A resource you follow has changed                                       |
| `onProgress`            | A long call has moved forward                                           |
| `onCancelled`           | A server has cancelled a request                                        |
| `onElicitationComplete` | A question answered in the browser is done                              |
| `onLogMessage`          | A server wrote to its log                                               |
| `onTaskStatus`          | A task changed state                                                    |

## Parts you can write yourself

| Class             | Write your own to                             |
| ----------------- | --------------------------------------------- |
| `SessionStore`    | keep sessions in any database                 |
| `ServerTransport` | serve over something other than HTTP or stdio |
| `McpConnector`    | reach servers in your own way                 |
