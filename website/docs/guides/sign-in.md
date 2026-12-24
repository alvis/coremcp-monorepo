---
title: Sign-in
description: Let people in with the identity provider you already have.
---

Core MCP doesn’t store passwords or issue its own accounts. Your identity provider signs people in. The HTTP server checks each token before a request reaches your handlers, and tells them who is calling.

```ts title="server.ts"
import { HTTPTransport } from '@coremcp/server-fastify';

await new HTTPTransport({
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
}).start();
```

## What callers get back

| Request                            | Status | Your handler                    |
| ---------------------------------- | ------ | ------------------------------- |
| No token, or one that isn’t active | 401    | Is not called                   |
| A token without the `tools` scope  | 403    | Is not called                   |
| A good token                       | 200    | Is called with `session.userId` |

## Choose a mode

| Mode        | Use it when                                                                | `session.userId` is                                   |
| ----------- | -------------------------------------------------------------------------- | ----------------------------------------------------- |
| `external`  | Your provider can register new clients by itself                           | The person’s id                                       |
| `proxy`     | It can’t, or it lacks PKCE. Core MCP adds the missing steps in front of it | The app’s id, the same for everyone who uses that app |
| `anonymous` | Everyone may call your tools                                               | Empty                                                 |

So use `external` when your rules depend on the person.

:::tip[Use the id in your handlers]

Signing in says who someone is. What they may do is up to you. [Handlers and events](./handlers-and-events.md) shows how to hide a tool from someone and refuse the call as well.

:::
