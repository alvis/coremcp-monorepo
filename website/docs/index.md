---
title: Introduction
description: Core MCP is a TypeScript implementation of the Model Context Protocol. It covers all five versions, as a server and as a client.
slug: /
---

MCP is how AI agents use tools. The protocol has had five versions, and the last one changed how clients and servers talk. Agents and tools move to it at different times, so for a long while they will not match.

Core MCP is made for that. One server answers every version, one client talks to every version, and you can put the two together to connect anything to anything.

## What you get

- **One handler for every version.** You write a tool once. Core MCP turns the answer into the shape each client expects.
- **No state in the server.** New clients need no session. Older ones have theirs in your store, so any copy can answer.
- **Every part can be replaced.** There are 16 server methods, 9 client events, and your own store, server transport or connector.
- **Sign-in on HTTP.** Tokens are checked before a request reaches your code, and your handlers know who is asking.

## The packages

Install only what you use. All of them start with `@coremcp/`.

| Package          | What it does                                                 |
| ---------------- | ------------------------------------------------------------ |
| `protocol`       | The five versions: every message shape, and the checks on it |
| `core`           | Sessions, the store class and shared tools                   |
| `server`         | Answers the protocol. This is where your handlers go         |
| `server-fastify` | Serves over HTTP, with sign-in                               |
| `server-stdio`   | Serves a program on the same machine                         |
| `client`         | Talks to many servers at once                                |
| `client-http`    | Connects over HTTP                                           |
| `client-stdio`   | Starts a local server and connects to it                     |
| `session-local`  | A session store that keeps files                             |

:::tip[Not sure you need it?]

If you have one server, a few tools and only new clients, the official SDK is enough. Core MCP earns its place when you sit between agents and tools you don’t control.

:::
