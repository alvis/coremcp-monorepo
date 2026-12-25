---
title: Stateless servers
description: Run as many copies as you like, and deploy whenever you want.
---

A server is easy to run when any copy can answer any request. The July 2026 version of MCP works that way. The four versions before it don’t, because they open a session first. Core MCP makes both behave the same.

## What happens to each client

| What happens          | July 2026 clients      | Older clients                                   |
| --------------------- | ---------------------- | ----------------------------------------------- |
| Before the first call | Nothing                | They open a session                             |
| Who they are          | Sent with each request | Kept in the session                             |
| What your store does  | It is not touched      | It keeps the session and a log of what happened |
| Which copy can answer | Any                    | Any copy that uses the same store               |

## Share the sessions

By default a server keeps sessions to itself. To run more than one copy, give them all the same store. A store is one class with six methods and one setting, and it can keep the sessions in Redis, Postgres, or any other database. In this example `db` is your own database code.

```ts title="store.ts"
import { SessionStore } from '@coremcp/core';
import type { SessionData, SessionEvent } from '@coremcp/core';

export class DatabaseStore extends SessionStore {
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

  async pushEvents(id: string, events: SessionEvent[]) {
    await db.append(id, events);

    return events;
  }

  async pullEvents(id: string, lastEventId: string) {
    return db.eventsAfter(id, lastEventId);
  }

  subscribe() {
    return () => {};
  }
}
```

```ts title="server.ts"
const mcpServer = new McpServer({
  serverInfo: { name: 'greeter', version: '1.0.0' },
  sessionStore: new DatabaseStore(),
});
```

:::tip[Get four things right]

- Add log entries in one step, so that two copies writing at once can’t erase each other.
- Use the entry’s id to skip one that is already there.
- When you save a session, keep the log entries you already have. Another copy may have added them.
- When `pullEvents` gets an id that isn’t in the log, return the whole log. Otherwise a copy can miss what another one wrote.

:::

## Which store to use

| You run                   | Use                                                        |
| ------------------------- | ---------------------------------------------------------- |
| Only July 2026 clients    | No store                                                   |
| One copy, for development | No store, or `LocalSessionStore` to keep sessions as files |
| Several copies            | Your own store on a database they share                    |
