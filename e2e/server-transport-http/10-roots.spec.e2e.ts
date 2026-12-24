/**
 * roots tests for the coremcp HTTP server transport via HttpMcpConnector
 *
 * validates server-initiated roots/list requests triggered via
 * the trigger-roots-list tool. the connector acts as the client,
 * responding to roots/list requests from our server via onRequest handler.
 * @see /e2e/interactions/10-roots.md for interaction specifications
 */

import { describe, expect } from 'vitest';

import { serverHttpTestWithFactory } from '../fixtures/http-test-fixtures';

// TEST SUITES //

describe('list roots', () => {
  serverHttpTestWithFactory(
    'should send roots/list to client and receive roots result [ROOTS-001]',
    async ({ createContext }) => {
      /* SPEC ALIGNMENT: PASS
       * verifies server can send roots/list request to client and receive a valid result.
       * per spec, servers can request the list of roots from supporting clients.
       * The server sends roots/list, and the client responds with a ListRootsResult containing roots array.
       * @see https://modelcontextprotocol.io/specification/2025-11-25/client/roots#listing-roots
       * @see https://github.com/modelcontextprotocol/typescript-sdk/blob/ccb78f20438a853f0205b8ed7f642af7780208e6/packages/server/src/server/server.ts#L643-L644
       */
      const context = await createContext({
        capabilities: { roots: { listChanged: true } },
        onRequest: async (request) => {
          if (request.method === 'roots/list') {
            return {
              result: {
                roots: [{ uri: 'file:///home/user/project', name: 'project' }],
              },
            };
          }

          throw new Error(`Unexpected request: ${request.method}`);
        },
      });

      // trigger-roots-list calls session.reply with roots/list
      // the connector should handle the request via onRequest
      const result = await context.connector.callTool('trigger-roots-list', {});

      expect(result.content).toBeDefined();

      const toolResult = result as {
        content: Array<{ type: string; text: string }>;
      };
      expect(toolResult.content[0]).toEqual(
        expect.objectContaining({
          type: 'text',
          text: expect.stringContaining('Roots received'),
        }),
      );
    },
  );

  serverHttpTestWithFactory(
    '* per speceive a valid roots structure from client [ROOTS-001]',
    async ({ createContext }) => {
      // SPEC ALIGNMENT: PASS
      /**
       * verifies the roots/list response contains a valid Root structure with uri and name fields.
       * per spec, each Root has a required uri (must be a file:// URI) and optional name field.
       * @see https://modelcontextprotocol.io/specification/2025-11-25/client/roots#root
       * @see https://github.com/modelcontextprotocol/typescript-sdk/blob/ccb78f20438a853f0205b8ed7f642af7780208e6/packages/server/src/server/server.ts#L643-L644
       */
      const context = await createContext({
        capabilities: { roots: { listChanged: true } },
        onRequest: async (request) => {
          if (request.method === 'roots/list') {
            return {
              result: {
                roots: [{ uri: 'file:///home/user/project', name: 'project' }],
              },
            };
          }

          throw new Error(`Unexpected request: ${request.method}`);
        },
      });

      const result = await context.connector.callTool('trigger-roots-list', {});

      const toolResult = result as {
        content: Array<{ type: string; text: string }>;
      };
      const responseText = toolResult.content[0]!.text;

      // the response contains the JSON stringified roots result
      expect(responseText).toContain('Roots received');

      // extract the JSON payload from the response text
      const jsonMatch = /Roots received: (.+)$/.exec(responseText);
      expect(jsonMatch).not.toBeNull();

      const rootsPayload = JSON.parse(jsonMatch![1]!) as {
        roots: Array<{ uri: string; name: string }>;
      };

      expect(rootsPayload).toEqual({
        roots: [{ uri: 'file:///home/user/project', name: 'project' }],
      });
    },
  );
});

describe('roots list changed notification', () => {
  serverHttpTestWithFactory(
    'should send notifications/roots/list_changed to server [ROOTS-002]',
    async ({ createContext }) => {
      // SPEC ALIGNMENT: PASS
      /**
       * verifies client can send notifications/roots/list_changed to the server.
       * per spec, when the list of roots changes, the client that supports listChanged
       * SHOULD send a notification to inform the server. This is a fire-and-forget notification.
       * @see https://modelcontextprotocol.io/specification/2025-11-25/client/roots#root-list-changes
       * @see https://github.com/modelcontextprotocol/typescript-sdk/blob/ccb78f20438a853f0205b8ed7f642af7780208e6/packages/client/src/client/client.ts#L1055-L1056
       */
      const context = await createContext({
        capabilities: { roots: { listChanged: true } },
        onRequest: async (request) => {
          if (request.method === 'roots/list') {
            return {
              result: {
                roots: [{ uri: 'file:///home/user/project', name: 'project' }],
              },
            };
          }

          throw new Error(`Unexpected request: ${request.method}`);
        },
      });

      // the connector can send roots/list_changed notification
      // this should not throw - it's a fire-and-forget notification
      await expect(
        context.connector.sendNotification('notifications/roots/list_changed'),
      ).resolves.toBeUndefined();
    },
  );

  serverHttpTestWithFactory(
    'should complete end-to-end roots flow after list_changed notification [ROOTS-002]',
    async ({ createContext }) => {
      // SPEC ALIGNMENT: PASS
      /**
       * verifies end-to-end flow: client sends list_changed notification, then server
       * re-requests roots/list and receives updated roots. per spec, after receiving a
       * list_changed notification, the server can re-request the root list to get updates.
       * @see https://modelcontextprotocol.io/specification/2025-11-25/client/roots#root-list-changes
       * @see https://github.com/modelcontextprotocol/typescript-sdk/blob/ccb78f20438a853f0205b8ed7f642af7780208e6/packages/client/src/client/client.ts#L1055-L1056
       */
      const context = await createContext({
        capabilities: { roots: { listChanged: true } },
        onRequest: async (request) => {
          if (request.method === 'roots/list') {
            return {
              result: {
                roots: [{ uri: 'file:///home/user/project', name: 'project' }],
              },
            };
          }

          throw new Error(`Unexpected request: ${request.method}`);
        },
      });

      // send notification to inform server that roots have changed
      await context.connector.sendNotification(
        'notifications/roots/list_changed',
      );

      // trigger the server to request the updated roots from the client
      const result = await context.connector.callTool('trigger-roots-list', {});

      const toolResult = result as {
        content: Array<{ type: string; text: string }>;
      };

      // verify the server received the roots from the client's onRequest handler
      expect(toolResult.content[0]).toEqual(
        expect.objectContaining({
          type: 'text',
          text: expect.stringContaining('Roots received'),
        }),
      );
    },
  );
});

describe('empty roots list', () => {
  serverHttpTestWithFactory(
    'should handle empty roots list from client [ROOTS-003]',
    async ({ createContext }) => {
      // SPEC ALIGNMENT: PASS
      /**
       * verifies server handles an empty roots array from the client gracefully.
       * per spec, the roots array in ListRootsResult may be empty, indicating
       * the client has no filesystem roots available.
       * @see https://modelcontextprotocol.io/specification/2025-11-25/client/roots#listing-roots
       * @see https://github.com/modelcontextprotocol/typescript-sdk/blob/ccb78f20438a853f0205b8ed7f642af7780208e6/packages/server/src/server/server.ts#L643-L644
       */
      const context = await createContext({
        capabilities: { roots: { listChanged: true } },
        onRequest: async (request) => {
          if (request.method === 'roots/list') {
            return {
              result: {
                roots: [],
              },
            };
          }

          throw new Error(`Unexpected request: ${request.method}`);
        },
      });

      const result = await context.connector.callTool('trigger-roots-list', {});

      const toolResult = result as {
        content: Array<{ type: string; text: string }>;
      };
      expect(toolResult.content).toBeDefined();
      expect(toolResult.content[0]).toEqual(
        expect.objectContaining({
          type: 'text',
          text: expect.stringContaining('Roots received'),
        }),
      );
    },
  );
});
