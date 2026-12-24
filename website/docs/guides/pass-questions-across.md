---
title: Pass questions across
description: Let a new tool ask an old client something, and the other way round.
---

Tools sometimes stop to ask: which region, are you sure, who approved this. The protocol calls this elicitation. Since June 2025 there have been two ways to do it, and they don’t fit together.

| What happens           | 2025 versions                              | July 2026 version                               |
| ---------------------- | ------------------------------------------ | ----------------------------------------------- |
| How the tool asks      | It sends a question while the call is open | It ends the call, with a question as the result |
| How the client answers | It replies to the question                 | It makes the call again, with the answer        |

A gateway can translate between them. The trick is to keep the tool’s call open on one side while the client’s call ends on the other.

```js title="questions.js"
import { StdioConnector } from '@coremcp/client-stdio';

const parked = new Map();

// connects to the server that has the tool, and sends its questions to `ask`
const open = async (tool, ask) => {
  const connector = new StdioConnector({
    ...servers[tool],
    clientInfo: { name: 'gateway', version: '1.0.0' },
    capabilities: { elicitation: { form: {} } },
    onRequest: async ({ params }) => ({ result: await ask(params) }),
  });
  await connector.connect();

  return connector;
};

// clients from 2025 hear the question while the call is still open
const askNow = async (session, question) => {
  const id = crypto.randomUUID();
  const answer = new Promise((resolve) => {
    const stop = session.addListener((event) => {
      if (event.type === 'client-message' && event.message.id === id) {
        stop();
        // an error means that nobody answered
        resolve(event.message.result ?? { action: 'cancel' });
      }
    });
  });
  await session.notify({ id, method: 'elicitation/create', params: question });

  return answer;
};

// clients from July 2026 get the question as a result, then call again
const askLater = (call, question) =>
  new Promise((resolve) => {
    call.answer = resolve;
    parked.set(call.id, call);
    call.reply.resolve({
      resultType: 'input_required',
      requestState: call.id,
      inputRequests: {
        answer: {
          method: 'elicitation/create',
          params: { mode: 'form', ...question },
        },
      },
    });
  });

const callTool = async (request, { session }) => {
  const waiting = parked.get(request.requestState);
  if (waiting) {
    // the second call brings the answer: hand it over and carry on
    waiting.reply = Promise.withResolvers();
    waiting.answer(request.inputResponses.answer);

    return waiting.reply.promise;
  }

  const call = { id: crypto.randomUUID(), reply: Promise.withResolvers() };
  const isNew = session.protocolVersion === '2026-07-28';
  const canAsk = session.capabilities.client?.elicitation;
  const server = await open(request.name, ({ mode, ...question }) => {
    if (!canAsk) {
      return { action: 'cancel' };
    }

    return isNew ? askLater(call, question) : askNow(session, question);
  });
  server
    .callTool(request.name, request.arguments)
    .then(
      (result) => call.reply.resolve(result),
      (error) => call.reply.reject(error),
    )
    .finally(() => {
      parked.delete(call.id);

      return server.disconnect();
    });

  return call.reply.promise;
};
```

`servers` is yours: the `name`, `command` and `args` that start the server of each tool. A client that can’t show questions never sees one. The tool is told that the question was cancelled.

:::tip[This one has to stay put]

Open calls are kept in this program’s memory, so the second call must reach the same copy. Send it there by its `requestState`, or keep this part to one copy.

:::

## What was tested

Clients and tools from the three versions that have questions, in all nine pairs, five times each, on 24 December 2026. All 45 questions came back with the right answer.
