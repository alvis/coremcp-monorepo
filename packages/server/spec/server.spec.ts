import { MemorySessionStore } from '@coremcp/core/session/store/memory';
import { JSONRPC_VERSION } from '@coremcp/protocol';

import { describe, expect, it, vi } from 'vitest';

import { McpServer } from '#server';

import {
  basicInitParams,
  basicServerInfo,
  cancelledNotificationMessageWithParams,
  connectionContext,
  contextWithNewSession,
  contextWithoutSessionId,
  contextWithPreviousSession,
  contextWithSession1Named,
  contextWithSession2Named,
  getSession,
  initializedNotificationMessage,
  malformedCancelledNotificationMessage,
  pingMessage,
  session,
  sessionData,
  sessionStore,
  sessionWithSubscriptions,
  setSession,
  testSessionForNotification,
  unknownMethodMessage,
  unknownNotificationMessage,
} from './fixtures';

import type { Log, SessionEvent } from '@coremcp/core';
import type {
  JsonRpcNotificationEnvelope,
  JsonRpcRequestEnvelope,
} from '@coremcp/protocol';

import type { ConnectionContext } from '#transport';
import type {
  CallTool,
  GetPrompt,
  ListPrompts,
  ListResources,
  ListTools,
  ReadResource,
} from '#types/handler';

// create mock handler functions
const listTools = vi.fn<ListTools>();
const callTool = vi.fn<CallTool>();
const listPrompts = vi.fn<ListPrompts>();
const getPrompt = vi.fn<GetPrompt>();
const listResources = vi.fn<ListResources>();
const readResource = vi.fn<ReadResource>();

// create a single base server with all capabilities for testing
const baseServer = new McpServer({
  serverInfo: basicServerInfo,
  sessionStore,
  tools: [
    {
      name: 'test-tool',
      description: 'Test tool',
      inputSchema: {
        type: 'object',
        properties: {},
        required: [],
      },
    },
    {
      name: 'mixed-tool',
      description: 'Mixed tool',
      inputSchema: {
        type: 'object',
        properties: {},
        required: [],
      },
    },
  ],
  prompts: [
    {
      name: 'test-prompt',
      description: 'Test prompt',
      arguments: [],
    },
  ],
  resources: [
    {
      uri: 'test://resource',
      name: 'Test Resource',
      description: 'Test resource',
      mimeType: 'text/plain',
    },
  ],
  handlers: {
    listTools,
    callTool,
    listPrompts,
    getPrompt,
    listResources,
    readResource,
  },
});

// create minimal server without capabilities for testing empty capabilities
const minimalServer = new McpServer({
  serverInfo: basicServerInfo,
  sessionStore,
});

// server with different session store for user testing
const serverWithDifferentUserStore = new McpServer({
  serverInfo: basicServerInfo,
  sessionStore: {
    get: vi.fn().mockResolvedValue({
      ...sessionData,
      id: 'previous-session-id',
      userId: 'user1',
    }),
    set: vi.fn(),
    drop: vi.fn(),
    pullEvents: vi.fn(),
    pushEvents: vi.fn(),
    subscribe: vi.fn(),
    capabilities: { push: false },
  },
});

vi.useFakeTimers();

describe('cl:McpServer', () => {
  describe('constructor', () => {
    it('should create server with configuration', () => {
      expect(baseServer).toBeInstanceOf(McpServer);
      expect(baseServer.capabilities).toBeDefined();
    });

    it('should create server and test basic functionality', () => {
      const capabilities = baseServer.capabilities;
      expect(capabilities).toBeDefined();
      expect(typeof capabilities).toBe('object');
    });
  });

  describe('gt:capabilities', () => {
    it('should compute capabilities for server with all features', () => {
      const capabilities = baseServer.capabilities;

      expect(capabilities).toEqual({
        logging: {},
        tools: { listChanged: true },
        prompts: { listChanged: true },
        resources: { listChanged: true, subscribe: true },
      });
    });

    it('should have only logging capability when no tools, prompts, or resources are configured', () => {
      const capabilities = minimalServer.capabilities;

      expect(capabilities).toEqual({
        logging: {},
        tools: undefined,
        prompts: undefined,
        resources: undefined,
      });
    });

    it('should compute capabilities correctly when handlers are provided', () => {
      const serverWithOnlyHandlers = new McpServer({
        serverInfo: basicServerInfo,
        handlers: {
          listTools: vi.fn(),
          callTool: vi.fn(),
          listPrompts: vi.fn(),
          getPrompt: vi.fn(),
          listResources: vi.fn(),
          readResource: vi.fn(),
        },
      });

      const capabilities = serverWithOnlyHandlers.capabilities;

      expect(capabilities).toEqual({
        logging: {},
        tools: { listChanged: true },
        prompts: { listChanged: true },
        resources: { listChanged: true, subscribe: true },
      });
    });

    it('should merge capabilities from both static and dynamic configurations', () => {
      const serverWithPartialCapabilities = new McpServer({
        serverInfo: basicServerInfo,
        tools: [
          {
            name: 'static-tool',
            description: 'Static tool',
            inputSchema: {
              type: 'object',
              properties: {},
              required: [],
            },
          },
        ],
        handlers: {
          listPrompts: vi.fn(),
          getPrompt: vi.fn(),
        },
      });

      const capabilities = serverWithPartialCapabilities.capabilities;

      expect(capabilities).toEqual({
        logging: {},
        tools: { listChanged: true },
        prompts: { listChanged: true },
        resources: undefined,
      });
    });
  });

  describe('gt:status', () => {
    it('should return server status with pending requests and total sessions', async () => {
      await baseServer.initializeSession(
        basicInitParams,
        contextWithNewSession,
      );

      const status = baseServer.status;

      expect(status.totalSessions).toBeGreaterThanOrEqual(1);
      expect(status.pendingRequests).toBe(0);
    });
  });

  describe('mt:handleMessage', () => {
    it('should handle ping message via handleMessage', async () => {
      // initialize a session so resumeSession can find it
      const initSession = await baseServer.initializeSession(
        basicInitParams,
        connectionContext,
      );
      const mockWrite = vi.fn();
      const context: ConnectionContext = {
        ...connectionContext,
        sessionId: initSession.id,
        write: mockWrite,
      };

      await baseServer.handleMessage(pingMessage, context);

      expect(mockWrite).toHaveBeenCalledWith({
        jsonrpc: JSONRPC_VERSION,
        id: pingMessage.id,
        result: {},
      });
    });

    it('should invoke onInitialize callback when provided during initialization', async () => {
      const onInitializeCallback = vi.fn();
      const mockWrite = vi.fn();
      const context: ConnectionContext = {
        ...connectionContext,
        write: mockWrite,
      };
      const initializeMessage: JsonRpcRequestEnvelope = {
        jsonrpc: JSONRPC_VERSION,
        method: 'initialize',
        id: 'init-1',
        params: basicInitParams,
      };

      await baseServer.handleMessage(initializeMessage, context, {
        onInitialize: onInitializeCallback,
      });

      expect(onInitializeCallback).toHaveBeenCalledOnce();
      expect(onInitializeCallback).toHaveBeenCalledWith(
        expect.objectContaining({
          id: expect.any(String),
          protocolVersion: expect.any(String),
        }),
      );
    });
  });

  describe('mt:initializeSession', () => {
    it('should create new session with userId from context', async () => {
      getSession.mockResolvedValue(null);

      const contextWithUser: ConnectionContext = {
        ...connectionContext,
        userId: 'user-1',
      };

      const result = await baseServer.initializeSession(
        basicInitParams,
        contextWithUser,
      );

      // check that a session ID was generated
      expect(result.id).toBeTruthy();
      expect(typeof result.id).toBe('string');
      expect(result.id.length).toBeGreaterThan(0);
      expect(result.userId).toBe('user-1');
    });

    it('should handle initializeSession with basic context', async () => {
      const sessionResult = await baseServer.initializeSession(
        basicInitParams,
        connectionContext,
      );

      expect(sessionResult).toBeDefined();
      // server generates its own ID since there's no previous session
      expect(sessionResult.id).toBeTruthy();
      expect(typeof sessionResult.id).toBe('string');
      expect(sessionResult.id.length).toBeGreaterThan(0);
    });

    it('should always create new session when initializeSession is called', async () => {
      getSession.mockResolvedValue({
        ...sessionData,
        id: 'previous-session-id',
        userId: 'user1',
      });

      const result = await baseServer.initializeSession(
        basicInitParams,
        contextWithPreviousSession,
      );

      // should always create a new session
      expect(result.id).toBeTruthy();
      expect(typeof result.id).toBe('string');
    });

    it('should create new session with different user', async () => {
      const result = await serverWithDifferentUserStore.initializeSession(
        basicInitParams,
        contextWithNewSession,
      );

      expect(result.id).toBeTruthy();
      expect(typeof result.id).toBe('string');
    });

    it('should generate new sessionId when context.sessionId is undefined', async () => {
      getSession.mockResolvedValueOnce(null);

      const sessionResult = await baseServer.initializeSession(
        basicInitParams,
        contextWithoutSessionId,
      );

      // should generate a new ID since sessionId is undefined
      expect(sessionResult.id).toBeDefined();
      expect(typeof sessionResult.id).toBe('string');
      expect(sessionResult.id.length).toBeGreaterThan(0);
    });

    it('should exercise save callback when session store is available', async () => {
      getSession.mockResolvedValueOnce(null);
      const session = await baseServer.initializeSession(
        basicInitParams,
        connectionContext,
      );

      // trigger the save callback by calling the save method on the session
      await session.save();

      expect(setSession).toHaveBeenCalledWith(session.toJSON());
    });
  });

  describe('mt:handleRequestMessage', () => {
    it('should not pass a request for input on to a session', async () => {
      const write =
        vi.fn<
          (msg: import('@coremcp/protocol').JsonRpcMessage) => Promise<void>
        >();
      callTool.mockResolvedValueOnce({
        resultType: 'input_required',
        requestState: 'step-1',
      });

      await baseServer.handleRequestMessage({
        message: {
          jsonrpc: JSONRPC_VERSION,
          id: 'needs-input',
          method: 'tools/call',
          params: { name: 'test-tool' },
        },
        session,
        write,
        channelId: 'test-channel',
      });

      expect(write).toHaveBeenCalledExactlyOnceWith({
        jsonrpc: JSONRPC_VERSION,
        id: 'needs-input',
        error: expect.objectContaining({
          code: -32_603,
          message: expect.stringContaining('needs input from the client'),
        }),
      });
    });

    it('should route error response for unknown request method', async () => {
      const writeSpy =
        vi.fn<
          (msg: import('@coremcp/protocol').JsonRpcMessage) => Promise<void>
        >();

      await baseServer.handleRequestMessage({
        message: unknownMethodMessage,
        session,
        write: writeSpy,
        channelId: 'test-channel',
      });

      expect(writeSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          id: unknownMethodMessage.id,
          error: expect.objectContaining({
            message: expect.stringContaining('Unknown request'),
          }),
        }),
      );
    });
  });

  describe('mt:handleNotificationMessage', () => {
    it('should handle notifications/initialized message', async () => {
      const result = baseServer.handleNotificationMessage(
        initializedNotificationMessage,
        session,
      );

      await expect(result).resolves.toBe(undefined);
    });

    it('should handle notifications/cancelled message and abort active request', async () => {
      let wasCancelled = false;
      callTool.mockImplementation(
        async (_params, context) =>
          new Promise((resolve, reject) => {
            const timeoutId = setTimeout(() => {
              resolve({
                content: [{ type: 'text', text: 'Tool completed' }],
              });
            }, 5000); // 5 second delay

            // listen for abort signal
            context.abort.addEventListener('abort', () => {
              clearTimeout(timeoutId);
              wasCancelled = true;
              reject(new Error('Request was cancelled'));
            });
          }),
      );

      // create a proper session for testing
      const session = await baseServer.initializeSession(
        basicInitParams,
        connectionContext,
      );

      // start a time-consuming tool call request
      const toolCallMessage: JsonRpcRequestEnvelope = {
        jsonrpc: JSONRPC_VERSION,
        method: 'tools/call',
        id: 'test-request-123',
        params: {
          name: 'test-tool',
          arguments: {},
        },
      };

      // start the request but don't await it
      const toolCallPromise = baseServer.handleRequestMessage({
        message: toolCallMessage,
        session,
        write: connectionContext.write,
        channelId: connectionContext.channelId,
      });

      // advance timers to let the request start
      await vi.advanceTimersByTimeAsync(100);

      // send cancellation notification
      await baseServer.handleNotificationMessage(
        cancelledNotificationMessageWithParams,
        session,
      );

      // wait for the request to complete (it should send error response)
      await toolCallPromise;

      // verify the cancellation was triggered
      expect(wasCancelled).toBe(true);
    });

    it('should handle unknown notification gracefully', async () => {
      const notifySpy = vi.spyOn(session, 'notify');

      await baseServer.handleNotificationMessage(
        unknownNotificationMessage,
        session,
      );

      expect(notifySpy).toHaveBeenCalledWith(
        expect.objectContaining({
          error: expect.objectContaining({
            code: expect.any(Number),
            message: expect.any(String),
          }),
        }),
      );

      notifySpy.mockRestore();
    });

    it('should handle notification with malformed message', async () => {
      const malformedMessage: JsonRpcNotificationEnvelope =
        malformedCancelledNotificationMessage as JsonRpcNotificationEnvelope;

      const notifySpy = vi.spyOn(session, 'notify');

      await baseServer.handleNotificationMessage(malformedMessage, session);

      expect(notifySpy).toHaveBeenCalled();

      notifySpy.mockRestore();
    });

    it('should handle unknown notification method in handleNotificationMessage', async () => {
      const notifySpy = vi.spyOn(testSessionForNotification, 'notify');

      await baseServer.handleNotificationMessage(
        unknownNotificationMessage,
        testSessionForNotification,
      );

      expect(notifySpy).toHaveBeenCalledWith(
        expect.objectContaining({
          error: expect.any(Object),
        }),
      );

      notifySpy.mockRestore();
    });
  });

  describe('mt:notifyListChanged', () => {
    it('should notify every session of a changed list', async () => {
      const current = await baseServer.initializeSession(
        basicInitParams,
        connectionContext,
      );
      const notifySpy = vi.spyOn(current, 'notify');

      await baseServer.notifyListChanged('tools');

      expect(notifySpy).toHaveBeenCalledExactlyOnceWith({
        method: 'notifications/tools/list_changed',
      });
    });
  });

  describe('mt:notifyResourceUpdate', () => {
    it('should return undefined when no subscribers exist', async () => {
      const result = await baseServer.notifyResourceUpdate('test://resource');
      expect(result).toBe(undefined);

      // also test with promise syntax
      await expect(
        baseServer.notifyResourceUpdate('test://resource'),
      ).resolves.toBe(undefined);
    });

    it('should notify subscribers of resource update', async () => {
      // initialize sessions for each user
      const session1 = await baseServer.initializeSession(basicInitParams, {
        ...connectionContext,
      });

      const session2 = await baseServer.initializeSession(basicInitParams, {
        ...connectionContext,
      });

      const session3 = await baseServer.initializeSession(basicInitParams, {
        ...connectionContext,
      });

      // each user submits a subscription request for the same resource
      session1.subscribeResource('test://resource');
      session2.subscribeResource('test://resource');
      session3.subscribeResource('test://resource');

      // pretend user 3 now unsubscribes from the resource
      session3.unsubscribeResource('test://resource');

      const notifySpy1 = vi.spyOn(session1, 'notify');
      const notifySpy2 = vi.spyOn(session2, 'notify');
      const notifySpy3 = vi.spyOn(session3, 'notify');

      await baseServer.notifyResourceUpdate('test://resource');

      // verify subscribed sessions received the notification
      expect(notifySpy1).toHaveBeenCalledWith({
        method: 'notifications/resources/updated',
        params: { uri: 'test://resource' },
      });

      expect(notifySpy2).toHaveBeenCalledWith({
        method: 'notifications/resources/updated',
        params: { uri: 'test://resource' },
      });

      // session3 unsubscribed so should not be notified
      expect(notifySpy3).not.toHaveBeenCalledWith({
        method: 'notifications/resources/updated',
        params: { uri: 'test://resource' },
      });

      notifySpy1.mockRestore();
      notifySpy2.mockRestore();
      notifySpy3.mockRestore();
    });
  });

  describe('mt:pauseSession', () => {
    it('should remove session from active sessions and subscriptions', async () => {
      const server = baseServer;
      getSession.mockResolvedValueOnce(null);
      const sessionResult = await server.initializeSession(
        basicInitParams,
        connectionContext,
      );
      sessionResult.subscribeResource('test://resource');

      const notifySpy = vi.spyOn(sessionResult, 'notify');

      await server.pauseSession(sessionResult);
      await server.notifyResourceUpdate('test://resource');

      expect(notifySpy).not.toHaveBeenCalledWith({
        method: 'notifications/resources/updated',
        params: { uri: 'test://resource' },
      });

      notifySpy.mockRestore();
    });

    it('should handle pauseSession', async () => {
      const result = async () => baseServer.pauseSession(session);

      await expect(result()).resolves.not.toThrow();
    });

    it('should clean up subscriptions when pausing session', async () => {
      await baseServer.pauseSession(sessionWithSubscriptions);

      await expect(
        baseServer.notifyResourceUpdate('test://resource1'),
      ).resolves.not.toThrow();
    });
  });

  describe('mt:terminalSession', () => {
    it('should terminate session and clean up resources', async () => {
      const dropSession = vi.fn();
      sessionStore.drop = dropSession;

      const contextWithUser: ConnectionContext = {
        ...connectionContext,
        userId: 'user-1',
      };

      // mock for initializeSession
      getSession.mockResolvedValueOnce(null);

      const sessionResult = await baseServer.initializeSession(
        basicInitParams,
        contextWithUser,
      );

      // subscribe to some resources
      sessionResult.subscribeResource('test://resource1');
      sessionResult.subscribeResource('test://resource2');

      const contextWithSession: ConnectionContext = {
        ...connectionContext,
        sessionId: sessionResult.id,
        userId: 'user-1',
      };

      // no need to mock storage - session is active and will be found in memory

      await baseServer.terminateSession(contextWithSession);

      // verify session was dropped from storage
      expect(dropSession).toHaveBeenCalledWith(sessionResult.id);

      // verify subscriptions were cleaned up by trying to notify
      const notifySpy = vi.spyOn(sessionResult, 'notify');
      await baseServer.notifyResourceUpdate('test://resource1');
      expect(notifySpy).not.toHaveBeenCalled();
      notifySpy.mockRestore();
    });

    it('should throw NOT_FOUND when session does not exist', async () => {
      getSession.mockResolvedValueOnce(null);

      const contextWithSession: ConnectionContext = {
        ...connectionContext,
        sessionId: 'non-existent-session',
        userId: 'user-1',
      };

      await expect(
        baseServer.terminateSession(contextWithSession),
      ).rejects.toThrow('Not Found: the requested session does not exist');
    });

    it('should throw FORBIDDEN when session belongs to different user', async () => {
      getSession.mockReset();
      getSession.mockResolvedValue({
        ...sessionData,
        id: 'test-session',
        userId: 'user-1', // different user
      });

      const contextWithSession: ConnectionContext = {
        ...connectionContext,
        sessionId: 'test-session',
        userId: 'user-2',
      };

      await expect(
        baseServer.terminateSession(contextWithSession),
      ).rejects.toThrow(
        'Forbidden: session does not belong to authenticated user',
      );
    });

    it('should clean up inactive session subscriptions', async () => {
      // mock a session that exists in storage but is not active
      getSession.mockReset();
      getSession.mockResolvedValue({
        ...sessionData,
        id: 'inactive-session',
        userId: 'user-1',
        subscriptions: ['test://resource1', 'test://resource2'],
      });

      const dropSession = vi.fn();
      sessionStore.drop = dropSession;

      const contextWithSession: ConnectionContext = {
        ...connectionContext,
        sessionId: 'inactive-session',
        userId: 'user-1',
      };

      await baseServer.terminateSession(contextWithSession);

      // verify session was dropped
      expect(dropSession).toHaveBeenCalledWith('inactive-session');
    });

    it('should handle session without authentication requirements', async () => {
      const serverWithoutAuth = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore,
        // no resolveUserId - authentication not required
      });

      const dropSession = vi.fn();
      sessionStore.drop = dropSession;

      getSession.mockReset();
      getSession.mockResolvedValue({
        ...sessionData,
        id: 'test-session',
        userId: null, // no user
      });

      const contextWithSession: ConnectionContext = {
        channelId: 'test-channel',
        sessionId: 'test-session',
        transport: 'test',
        abortSignal: new AbortController().signal,
        waitUntilClosed: Promise.resolve(),
        write: vi.fn(),
        // explicitly no userId
      };

      await serverWithoutAuth.terminateSession(contextWithSession);

      // should drop the session without authentication checks
      expect(dropSession).toHaveBeenCalledWith('test-session');
    });
  });

  describe('mt:#unsubscribeFromResource', () => {
    it('should handle subscribing and unsubscribing correctly', async () => {
      getSession.mockResolvedValueOnce(null);
      const sessionResult = await baseServer.initializeSession(
        basicInitParams,
        connectionContext,
      );

      // test unsubscribing from non-existent resource (should not throw)
      expect(() =>
        sessionResult.unsubscribeResource('test://nonexistent'),
      ).not.toThrow();

      // subscribe to a resource
      sessionResult.subscribeResource('test://resource');

      // verify subscription works
      const notifySpy1 = vi.spyOn(sessionResult, 'notify');
      await baseServer.notifyResourceUpdate('test://resource');
      expect(notifySpy1).toHaveBeenCalled();
      notifySpy1.mockRestore();

      // unsubscribe from the resource
      sessionResult.unsubscribeResource('test://resource');

      // verify no notifications are sent after unsubscribe
      const notifySpy2 = vi.spyOn(sessionResult, 'notify');
      await baseServer.notifyResourceUpdate('test://resource');
      expect(notifySpy2).not.toHaveBeenCalled();
      notifySpy2.mockRestore();
    });

    it('should delete subscription entry when last subscriber unsubscribes', async () => {
      const server = baseServer;

      getSession.mockResolvedValueOnce(null);
      const session1 = await server.initializeSession(
        basicInitParams,
        contextWithSession1Named,
      );

      getSession.mockResolvedValueOnce(null);
      const session2 = await server.initializeSession(
        basicInitParams,
        contextWithSession2Named,
      );

      // both sessions subscribe
      session1.subscribeResource('test://resource');
      session2.subscribeResource('test://resource');

      // unsubscribe first session
      session1.unsubscribeResource('test://resource');

      // second session should still receive notifications
      const notify2Spy = vi.spyOn(session2, 'notify');
      await server.notifyResourceUpdate('test://resource');
      expect(notify2Spy).toHaveBeenCalled();
      notify2Spy.mockRestore();

      // unsubscribe second session (last subscriber)
      session2.unsubscribeResource('test://resource');

      const notify2Spy2 = vi.spyOn(session2, 'notify');
      await server.notifyResourceUpdate('test://resource');
      expect(notify2Spy2).not.toHaveBeenCalled();
      notify2Spy2.mockRestore();
    });

    it('should properly clean up subscriptions data structure when unsubscribing', async () => {
      const server = baseServer;

      getSession.mockResolvedValueOnce(null);
      const session1 = await server.initializeSession(
        basicInitParams,
        contextWithSession1Named,
      );

      // subscribe to a resource
      session1.subscribeResource('test://cleanup-resource');

      // verify subscription exists by checking notification
      const notifySpy = vi.spyOn(session1, 'notify');
      await server.notifyResourceUpdate('test://cleanup-resource');
      expect(notifySpy).toHaveBeenCalled();
      notifySpy.mockRestore();

      // unsubscribe (this should trigger cleanup of empty subscription entry)
      session1.unsubscribeResource('test://cleanup-resource');

      // verify cleanup worked by ensuring no notification is sent
      const notifySpy2 = vi.spyOn(session1, 'notify');
      await server.notifyResourceUpdate('test://cleanup-resource');
      expect(notifySpy2).not.toHaveBeenCalled();
      notifySpy2.mockRestore();
    });
  });

  describe('mt:cleanupInactiveSessions', () => {
    it('should return 0 when no sessions exist', () => {
      const freshServer = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore,
      });

      const count = freshServer.cleanupInactiveSessions();

      expect(count).toBe(0);
      expect(freshServer.status.totalSessions).toBe(0);
    });

    it('should return 0 when all sessions are active', async () => {
      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore,
      });

      getSession.mockResolvedValueOnce(null);
      const session1 = await server.initializeSession(
        basicInitParams,
        contextWithSession1Named,
      );

      getSession.mockResolvedValueOnce(null);
      const session2 = await server.initializeSession(
        basicInitParams,
        contextWithSession2Named,
      );
      await session1.addEvent({
        type: 'channel-started',
        channelId: 'test-channel-1',
        recordedAt: Date.now(),
      });
      await session2.addEvent({
        type: 'channel-started',
        channelId: 'test-channel-2',
        recordedAt: Date.now(),
      });

      const count = server.cleanupInactiveSessions(1000);

      expect(count).toBe(0);
      expect(server.status.totalSessions).toBe(2);
    });

    it('should cleanup inactive sessions with default timeout', async () => {
      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore,
      });

      getSession.mockResolvedValueOnce(null);
      await server.initializeSession(basicInitParams, contextWithSession1Named);

      expect(server.status.totalSessions).toBe(1);

      vi.advanceTimersByTime(6 * 60 * 1000);

      const count = server.cleanupInactiveSessions();

      expect(count).toBe(1);
      expect(server.status.totalSessions).toBe(0);
    });

    it('should cleanup a session without a store', async () => {
      const server = new McpServer({ serverInfo: basicServerInfo });
      await server.initializeSession(basicInitParams, contextWithSession1Named);

      expect(server.cleanupInactiveSessions(0)).toBe(1);
    });

    it('should keep an active session that reads an old event of another server', async () => {
      const store = new MemorySessionStore();
      store.capabilities.push = false;
      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore: store,
      });
      const session = await server.initializeSession(
        basicInitParams,
        connectionContext,
      );
      await store.pushEvents(session.id, [
        {
          id: 'old',
          type: 'channel-started',
          channelId: 'channel',
          occurredAt: Date.now() - 600_000,
        },
      ]);

      await session.notify({ method: 'notifications/tools/list_changed' });

      expect(session.events.at(-1)?.id).toBe('old');
      expect(server.cleanupInactiveSessions(300_000)).toBe(0);
    });

    it('should keep a session whose client still listens', async () => {
      const server = new McpServer({ serverInfo: basicServerInfo });
      const session = await server.initializeSession(
        basicInitParams,
        contextWithSession1Named,
      );
      const { promise, resolve } = Promise.withResolvers<void>();
      const resumed = server.resumeMessage({
        ...connectionContext,
        sessionId: session.id,
        waitUntilClosed: promise,
      });
      await vi.waitFor(() => expect(session.isInUse).toBe(true));

      expect(server.cleanupInactiveSessions(0)).toBe(0);

      resolve();
      await resumed;
      expect(server.cleanupInactiveSessions(0)).toBe(1);
    });

    it('should cleanup inactive sessions with custom timeout', async () => {
      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore,
      });

      getSession.mockResolvedValueOnce(null);
      await server.initializeSession(basicInitParams, contextWithSession1Named);

      expect(server.status.totalSessions).toBe(1);

      vi.advanceTimersByTime(2 * 60 * 1000);

      const count = server.cleanupInactiveSessions(60_000);

      expect(count).toBe(1);
      expect(server.status.totalSessions).toBe(0);
    });

    it('should preserve active sessions and only cleanup inactive ones', async () => {
      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore,
      });

      getSession.mockResolvedValueOnce(null);
      const activeSession = await server.initializeSession(basicInitParams, {
        ...contextWithSession1Named,
        sessionId: 'active-session',
      });

      getSession.mockResolvedValueOnce(null);
      await server.initializeSession(basicInitParams, {
        ...contextWithSession1Named,
        sessionId: 'inactive-session-1',
      });

      getSession.mockResolvedValueOnce(null);
      await server.initializeSession(basicInitParams, {
        ...contextWithSession1Named,
        sessionId: 'inactive-session-2',
      });

      expect(server.status.totalSessions).toBe(3);

      vi.advanceTimersByTime(6 * 60 * 1000);
      await activeSession.addEvent({
        type: 'channel-started',
        channelId: 'test-channel-1',
      });

      const count = server.cleanupInactiveSessions(300_000);

      expect(count).toBe(2);
      expect(server.status.totalSessions).toBe(1);
    });

    it('should cleanup sessions and remove subscriptions', async () => {
      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore,
      });

      getSession.mockResolvedValueOnce(null);
      const sessionWithSub = await server.initializeSession(
        basicInitParams,
        contextWithSession1Named,
      );
      sessionWithSub.subscribeResource('test://resource');
      const sixMinutesAgo = Date.now() - 6 * 60 * 1000;
      await sessionWithSub.addEvent({
        type: 'channel-started',
        channelId: 'test-channel-1',
        recordedAt: sixMinutesAgo,
      });
      const notifySpyBefore = vi.spyOn(sessionWithSub, 'notify');
      await server.notifyResourceUpdate('test://resource');
      expect(notifySpyBefore).toHaveBeenCalled();
      notifySpyBefore.mockRestore();

      const count = server.cleanupInactiveSessions(0);

      expect(count).toBe(1);
      expect(server.status.totalSessions).toBe(0);
      getSession.mockResolvedValueOnce(null);
      const newSession = await server.initializeSession(basicInitParams, {
        ...contextWithSession1Named,
        sessionId: 'new-session',
      });
      const notifySpyAfter = vi.spyOn(newSession, 'notify');
      await server.notifyResourceUpdate('test://resource');
      expect(notifySpyAfter).not.toHaveBeenCalled();
      notifySpyAfter.mockRestore();
    });

    it('should drop session from storage', async () => {
      const testStore = {
        capabilities: { push: false },
        get: getSession,
        set: vi.fn().mockResolvedValue(undefined),
        drop: vi.fn().mockResolvedValue(undefined),
        pullEvents: vi.fn().mockResolvedValue([]),
        pushEvents: vi.fn().mockResolvedValue([]),
        subscribe: vi.fn().mockReturnValue(() => {}),
      };

      const dedicatedServer = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore: testStore,
      });

      getSession.mockResolvedValueOnce(null);
      const inactiveSession = await dedicatedServer.initializeSession(
        basicInitParams,
        contextWithSession1Named,
      );
      const sixMinutesAgo = Date.now() - 6 * 60 * 1000;
      await inactiveSession.addEvent({
        type: 'channel-started',
        channelId: 'test-channel-1',
        recordedAt: sixMinutesAgo,
      });

      const count = dedicatedServer.cleanupInactiveSessions(0);

      expect(count).toBe(1);
      expect(testStore.drop).toHaveBeenCalledWith(inactiveSession.id);
    });
  });

  describe('Session Management Options', () => {
    describe('sessionIdGenerator', () => {
      it('should use custom sessionIdGenerator when provided', async () => {
        const customSessionId = 'custom-session-abc123';
        const customGenerator = vi.fn().mockReturnValue(customSessionId);
        const server = new McpServer({
          serverInfo: basicServerInfo,
          sessionStore,
          sessionIdGenerator: customGenerator,
        });

        const session = await server.initializeSession(
          basicInitParams,
          connectionContext,
        );

        expect(session.id).toBe(customSessionId);
        expect(customGenerator).toHaveBeenCalled();
      });

      it('should fall back to default when generator returns invalid value', async () => {
        const mockLog = vi.fn();
        const invalidGenerator = vi.fn().mockReturnValue('');
        const server = new McpServer({
          serverInfo: basicServerInfo,
          sessionStore,
          sessionIdGenerator: invalidGenerator,
          log: mockLog,
        });

        const session = await server.initializeSession(
          basicInitParams,
          connectionContext,
        );

        expect(session.id).toBeTruthy();
        expect(session.id).not.toBe('');
        expect(typeof session.id).toBe('string');
        expect(session.id.length).toBeGreaterThan(0);
        expect(mockLog).toHaveBeenCalledWith(
          'warn',
          'sessionIdGenerator returned invalid ID, using default',
        );
      });

      it('should fall back to default when generator throws error', async () => {
        const mockLog = vi.fn();
        const errorGenerator = vi.fn().mockImplementation(() => {
          throw new Error('Generator failed');
        });
        const server = new McpServer({
          serverInfo: basicServerInfo,
          sessionStore,
          sessionIdGenerator: errorGenerator,
          log: mockLog,
        });

        const session = await server.initializeSession(
          basicInitParams,
          connectionContext,
        );

        expect(session.id).toBeTruthy();
        expect(typeof session.id).toBe('string');
        expect(session.id.length).toBeGreaterThan(0);
        expect(mockLog).toHaveBeenCalledWith(
          'error',
          'sessionIdGenerator failed, using default',
          expect.objectContaining({
            error: expect.objectContaining({ type: 'Error' }),
          }),
        );
      });

      it('should use default generator when sessionIdGenerator not provided', async () => {
        const server = new McpServer({
          serverInfo: basicServerInfo,
          sessionStore,
        });

        const session = await server.initializeSession(
          basicInitParams,
          connectionContext,
        );

        expect(session.id).toBeTruthy();
        expect(typeof session.id).toBe('string');
        expect(session.id.length).toBeGreaterThan(0);
      });
    });

    describe('onSessionInitialized', () => {
      it('should call onSessionInitialized after session created', async () => {
        const onSessionInitialized = vi.fn().mockResolvedValue(undefined);
        const server = new McpServer({
          serverInfo: basicServerInfo,
          sessionStore,
          onSessionInitialized,
        });
        const contextWithUser: ConnectionContext = {
          ...connectionContext,
          userId: 'test-user-123',
        };

        const session = await server.initializeSession(
          basicInitParams,
          contextWithUser,
        );

        await vi.waitFor(() => {
          expect(onSessionInitialized).toHaveBeenCalledWith(
            session.id,
            'test-user-123',
          );
        });
      });

      it('should not block session creation if callback throws error', async () => {
        const mockLog = vi.fn();
        const failingCallback = vi
          .fn()
          .mockRejectedValue(new Error('Callback failed'));
        const server = new McpServer({
          serverInfo: basicServerInfo,
          sessionStore,
          onSessionInitialized: failingCallback,
          log: mockLog,
        });

        const session = await server.initializeSession(
          basicInitParams,
          connectionContext,
        );

        expect(session).toBeDefined();
        expect(session.id).toBeTruthy();

        await vi.waitFor(() => {
          expect(mockLog).toHaveBeenCalledWith(
            'error',
            'onSessionInitialized callback failed',
            expect.objectContaining({
              sessionId: session.id,
              error: expect.any(Error),
            }),
          );
        });
      });

      it('should not call onSessionInitialized when not provided', async () => {
        const server = new McpServer({
          serverInfo: basicServerInfo,
          sessionStore,
        });

        const session = await server.initializeSession(
          basicInitParams,
          connectionContext,
        );

        expect(session).toBeDefined();
      });
    });

    describe('combined usage', () => {
      it('should support both sessionIdGenerator and onSessionInitialized together', async () => {
        const customSessionId = 'combined-test-session-xyz';
        const customGenerator = vi.fn().mockReturnValue(customSessionId);
        const onSessionInitialized = vi.fn().mockResolvedValue(undefined);
        const server = new McpServer({
          serverInfo: basicServerInfo,
          sessionStore,
          sessionIdGenerator: customGenerator,
          onSessionInitialized,
        });
        const contextWithUser: ConnectionContext = {
          ...connectionContext,
          userId: 'test-user-456',
        };

        const session = await server.initializeSession(
          basicInitParams,
          contextWithUser,
        );

        expect(session.id).toBe(customSessionId);
        expect(customGenerator).toHaveBeenCalled();

        await vi.waitFor(() => {
          expect(onSessionInitialized).toHaveBeenCalledWith(
            customSessionId,
            'test-user-456',
          );
        });
      });
    });
  });

  describe('Session storage subscription', () => {
    const event: SessionEvent = {
      id: 'event',
      type: 'channel-started',
      channelId: 'channel',
      occurredAt: Date.now(),
    };

    it('should add events from the store to a session it initialized', async () => {
      const store = new MemorySessionStore();
      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore: store,
      });
      const session = await server.initializeSession(
        basicInitParams,
        connectionContext,
      );

      await store.pushEvents(session.id, [event]);

      expect(session.events).toContainEqual(expect.objectContaining(event));
    });

    it('should share a session that is resumed twice at once', async () => {
      const store = new MemorySessionStore();
      await store.set({ ...sessionData, id: 'stored', userId: null });
      const get = vi.spyOn(store, 'get');
      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore: store,
      });
      const context = { ...connectionContext, sessionId: 'stored' };

      await Promise.all([
        server.handleMessage(pingMessage, context),
        server.handleMessage(pingMessage, context),
      ]);

      expect(get).toHaveBeenCalledOnce();
      expect(server.status.totalSessions).toBe(1);
    });

    it('should resume a session for its owner while somebody else tries', async () => {
      const store = new MemorySessionStore();
      await store.set({ ...sessionData, id: 'stored', userId: 'owner' });
      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore: store,
      });
      const context = { ...connectionContext, sessionId: 'stored' };

      const results = await Promise.allSettled([
        server.handleMessage(pingMessage, { ...context, userId: 'stranger' }),
        server.handleMessage(pingMessage, { ...context, userId: 'owner' }),
        server.handleMessage(pingMessage, { ...context, userId: 'stranger' }),
      ]);

      expect(results.map(({ status }) => status)).toEqual([
        'rejected',
        'fulfilled',
        'rejected',
      ]);
    });

    it('should tell a resumed session about resources it subscribed to', async () => {
      const store = new MemorySessionStore();
      const uri = 'test://resource';
      await store.set({
        ...sessionData,
        id: 'stored',
        userId: null,
        subscriptions: [uri],
      });
      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore: store,
      });
      await server.handleMessage(pingMessage, {
        ...connectionContext,
        sessionId: 'stored',
      });

      await server.notifyResourceUpdate(uri);

      expect((await store.get('stored'))?.events).toContainEqual(
        expect.objectContaining({
          message: expect.objectContaining({
            method: 'notifications/resources/updated',
          }),
        }),
      );
    });

    it('should resume a session once the store works again', async () => {
      const store = new MemorySessionStore();
      await store.set({ ...sessionData, id: 'stored', userId: null });
      vi.spyOn(store, 'pushEvents').mockRejectedValueOnce(
        new Error('disk full'),
      );
      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore: store,
      });
      const context = { ...connectionContext, sessionId: 'stored' };

      await expect(server.handleMessage(pingMessage, context)).rejects.toThrow(
        'disk full',
      );
      await expect(
        server.handleMessage(pingMessage, context),
      ).resolves.toBeUndefined();
    });

    it('should log when the store fails while nobody waits', async () => {
      const store = new MemorySessionStore();
      const serverLog = vi.fn<Log>();
      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore: store,
        log: serverLog,
      });
      const session = await server.initializeSession(
        basicInitParams,
        connectionContext,
      );
      const { promise, resolve } = Promise.withResolvers<void>();
      const resumed = server.resumeMessage({
        ...connectionContext,
        sessionId: session.id,
        waitUntilClosed: promise,
      });
      await vi.waitFor(() =>
        expect(serverLog).toHaveBeenCalledWith(
          'debug',
          'session found',
          expect.anything(),
        ),
      );
      vi.spyOn(store, 'pullEvents').mockRejectedValue(new Error('disk full'));
      vi.spyOn(store, 'set').mockRejectedValue(new Error('disk full'));
      vi.spyOn(store, 'drop').mockRejectedValue(new Error('disk full'));

      session.subscribeResource('test://resource');
      resolve();
      await resumed;
      server.cleanupInactiveSessions(0);

      await vi.waitFor(() =>
        expect(
          serverLog.mock.calls
            .filter(([level]) => level === 'error')
            .map(([, message]) => message)
            .toSorted(),
        ).toEqual([
          'failed to drop an inactive session',
          'failed to follow up on a session event',
          'failed to record the end of a channel',
        ]),
      );
    });

    it('should not start a session that cannot be stored', async () => {
      const store = new MemorySessionStore();
      vi.spyOn(store, 'set').mockRejectedValue(new Error('disk full'));
      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore: store,
      });

      await expect(
        server.initializeSession(basicInitParams, connectionContext),
      ).rejects.toThrow('disk full');
    });

    it('should leave no session behind when its start cannot be stored', async () => {
      const store = new MemorySessionStore();
      const set = vi.spyOn(store, 'set');
      const unsubscribe = vi.fn();
      vi.spyOn(store, 'subscribe').mockReturnValue(unsubscribe);
      vi.spyOn(store, 'pushEvents').mockRejectedValue(new Error('disk full'));
      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore: store,
      });

      await expect(
        server.initializeSession(basicInitParams, connectionContext),
      ).rejects.toThrow('disk full');

      expect(server.status.totalSessions).toBe(0);
      expect(unsubscribe).toHaveBeenCalledOnce();
      const [data] = set.mock.calls[0]!;
      expect(await store.get(data.id)).toBeNull();
    });

    it('should stop following the store when it closes', async () => {
      const store = new MemorySessionStore();
      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore: store,
      });
      const session = await server.initializeSession(
        basicInitParams,
        connectionContext,
      );

      await server.close();
      await store.pushEvents(session.id, [event]);

      expect(session.events).not.toContainEqual(expect.objectContaining(event));
    });

    it('should end a replay of notifications without waiting for an answer', async () => {
      const server = new McpServer({ serverInfo: basicServerInfo });
      const session = await server.initializeSession(
        basicInitParams,
        connectionContext,
      );
      const methods = ['notifications/one', 'notifications/two'];
      for (const method of methods) {
        await session.notify({ method });
      }
      const timers = vi.getTimerCount();
      const write = vi.fn<ConnectionContext['write']>();

      await server.resumeMessage({
        ...connectionContext,
        sessionId: session.id,
        lastEventId: session.events.at(-2)!.id,
        write,
      });

      expect(write.mock.calls).toEqual([
        [expect.objectContaining({ method: methods[1] })],
      ]);
      expect(vi.getTimerCount()).toBe(timers);
    });
  });

  describe('m:handleMessage error handling', () => {
    it('should catch and log errors from validateInitializeRequest', async () => {
      const mockLog = vi.fn();
      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore,
        log: mockLog,
      });

      const invalidInitMessage = {
        jsonrpc: JSONRPC_VERSION,
        method: 'initialize',
        id: 1,
        params: { invalid: 'params' },
      } as any;

      await expect(
        server.handleMessage(invalidInitMessage, connectionContext),
      ).rejects.toThrow();

      expect(mockLog).toHaveBeenCalledWith(
        'error',
        'failed to handle JSON-RPC message',
        expect.objectContaining({
          message: invalidInitMessage,
          error: expect.any(Object),
        }),
      );
    });
  });

  describe('mt:resumeMessage', () => {
    it('should resume session and wait until closed', async () => {
      const { promise: closedPromise, resolve: closeConnection } =
        Promise.withResolvers<void>();

      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore,
      });

      const session = await server.initializeSession(
        basicInitParams,
        connectionContext,
      );

      const resumeContext: ConnectionContext = {
        channelId: 'resume-channel',
        sessionId: session.id,
        transport: 'sse',
        abortSignal: new AbortController().signal,
        waitUntilClosed: closedPromise,
        write: vi.fn(),
      };

      const resumePromise = server.resumeMessage(resumeContext);

      await vi.advanceTimersByTimeAsync(100);

      closeConnection();

      await resumePromise;

      expect(resumeContext.write).not.toHaveBeenCalled();
    });

    it('should handle session resumption without lastEventId', async () => {
      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore,
      });

      const session = await server.initializeSession(
        basicInitParams,
        connectionContext,
      );

      const { promise: closedPromise, resolve: closeConnection } =
        Promise.withResolvers<void>();

      const resumeContext: ConnectionContext = {
        channelId: 'resume-channel',
        sessionId: session.id,
        transport: 'sse',
        abortSignal: new AbortController().signal,
        waitUntilClosed: closedPromise,
        write: vi.fn(),
      };

      const resumePromise = server.resumeMessage(resumeContext);

      await vi.advanceTimersByTimeAsync(50);

      closeConnection();

      await resumePromise;

      expect(resumeContext.write).not.toHaveBeenCalled();
    });

    it('should reject when resuming active session with wrong user', async () => {
      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore,
      });

      const session = await server.initializeSession(basicInitParams, {
        ...connectionContext,
        userId: 'user-1',
      });

      const resumeContext: ConnectionContext = {
        channelId: 'resume-channel',
        sessionId: session.id,
        transport: 'sse',
        abortSignal: new AbortController().signal,
        waitUntilClosed: Promise.resolve(),
        write: vi.fn(),
        userId: 'user-2',
      };

      await expect(server.resumeMessage(resumeContext)).rejects.toThrow(
        'Forbidden: session does not belong to authenticated user',
      );
    });

    it('should reject when resuming stored session with wrong user', async () => {
      getSession.mockReset();
      getSession.mockResolvedValue({
        ...sessionData,
        id: 'stored-session',
        userId: 'user-1',
      });

      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore,
      });

      const resumeContext: ConnectionContext = {
        channelId: 'resume-channel',
        sessionId: 'stored-session',
        transport: 'sse',
        abortSignal: new AbortController().signal,
        waitUntilClosed: Promise.resolve(),
        write: vi.fn(),
        userId: 'user-2',
      };

      await expect(server.resumeMessage(resumeContext)).rejects.toThrow(
        'Forbidden: session does not belong to authenticated user',
      );
    });

    it('should successfully resume stored session with matching user', async () => {
      getSession.mockResolvedValueOnce({
        ...sessionData,
        id: 'stored-session',
        userId: 'user-1',
      });

      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore,
      });

      const { promise: closedPromise, resolve: closeConnection } =
        Promise.withResolvers<void>();

      const resumeContext: ConnectionContext = {
        channelId: 'resume-channel',
        sessionId: 'stored-session',
        transport: 'sse',
        abortSignal: new AbortController().signal,
        waitUntilClosed: closedPromise,
        write: vi.fn(),
        userId: 'user-1',
      };

      const resumePromise = server.resumeMessage(resumeContext);

      await vi.advanceTimersByTimeAsync(50);

      closeConnection();

      await expect(resumePromise).resolves.not.toThrow();
    });

    it('should successfully resume active session and update channel', async () => {
      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore,
      });

      const session = await server.initializeSession(basicInitParams, {
        ...connectionContext,
        userId: 'user-1',
      });

      const { promise: closedPromise, resolve: closeConnection } =
        Promise.withResolvers<void>();

      const resumeContext: ConnectionContext = {
        channelId: 'new-channel',
        sessionId: session.id,
        transport: 'sse',
        abortSignal: new AbortController().signal,
        waitUntilClosed: closedPromise,
        write: vi.fn(),
        userId: 'user-1',
      };

      const resumePromise = server.resumeMessage(resumeContext);

      await vi.advanceTimersByTimeAsync(50);

      closeConnection();

      await resumePromise;

      expect(resumeContext.write).not.toHaveBeenCalled();
    });

    it('should exercise active session notify when resuming and sending notification', async () => {
      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore,
      });

      const session = await server.initializeSession(basicInitParams, {
        ...connectionContext,
        userId: 'user-1',
      });

      session.subscribeResource('test://notification-resource');

      const resumeContext: ConnectionContext = {
        channelId: 'new-channel',
        sessionId: session.id,
        transport: 'sse',
        abortSignal: new AbortController().signal,
        waitUntilClosed: new Promise(() => {}),
        write: vi.fn(),
        userId: 'user-1',
      };

      const requestMessage: JsonRpcRequestEnvelope = {
        jsonrpc: JSONRPC_VERSION,
        method: 'resources/list',
        id: 'test-request',
        params: {},
      };

      await server.handleMessage(requestMessage, resumeContext);

      const notifySpy = vi.spyOn(session, 'notify');
      await server.notifyResourceUpdate('test://notification-resource');

      expect(notifySpy).toHaveBeenCalledWith({
        method: 'notifications/resources/updated',
        params: { uri: 'test://notification-resource' },
      });

      notifySpy.mockRestore();
    });

    it('should exercise stored session write function and hooks when resuming', async () => {
      const storedSessionData = {
        ...sessionData,
        id: 'stored-session-with-hooks',
        userId: 'user-1',
        subscriptions: ['test://existing-subscription'],
      };

      getSession.mockReset();
      getSession.mockResolvedValue(storedSessionData);

      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore,
      });

      const mockWrite = vi.fn();
      const resumeContext: ConnectionContext = {
        channelId: 'resume-channel',
        sessionId: 'stored-session-with-hooks',
        transport: 'sse',
        abortSignal: new AbortController().signal,
        waitUntilClosed: new Promise(() => {}),
        write: mockWrite,
        userId: 'user-1',
      };

      const requestMessage: JsonRpcRequestEnvelope = {
        jsonrpc: JSONRPC_VERSION,
        method: 'resources/list',
        id: 'test-request',
        params: {},
      };

      await server.handleMessage(requestMessage, resumeContext);

      expect(mockWrite).toHaveBeenCalled();
      expect(mockWrite).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'test-request',
          result: expect.any(Object),
        }),
      );

      const subscriberMessage: JsonRpcRequestEnvelope = {
        jsonrpc: JSONRPC_VERSION,
        method: 'resources/subscribe',
        id: 'subscribe-request',
        params: { uri: 'test://new-resource' },
      };

      await server.handleMessage(subscriberMessage, resumeContext);

      expect(mockWrite).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'subscribe-request',
          result: expect.any(Object),
        }),
      );

      const unsubscribeMessage: JsonRpcRequestEnvelope = {
        jsonrpc: JSONRPC_VERSION,
        method: 'resources/unsubscribe',
        id: 'unsubscribe-request',
        params: { uri: 'test://new-resource' },
      };

      await server.handleMessage(unsubscribeMessage, resumeContext);

      expect(mockWrite).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'unsubscribe-request',
          result: expect.any(Object),
        }),
      );

      getSession.mockReset();
    });

    it('should replay events when resuming with lastEventId', async () => {
      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore,
      });

      const session = await server.initializeSession(
        basicInitParams,
        connectionContext,
      );

      await session.addEvent({
        type: 'client-message',
        message: {
          jsonrpc: JSONRPC_VERSION,
          method: 'resources/list',
          id: 'test-request',
          params: {},
        },
      });

      await session.addEvent({
        type: 'server-message',
        message: {
          jsonrpc: JSONRPC_VERSION,
          id: 'test-request',
          result: { resources: [] },
        },
        responseToRequestId: 'test-request',
      });

      await session.addEvent({
        type: 'server-message',
        message: {
          jsonrpc: JSONRPC_VERSION,
          id: 'test-request',
          result: { final: true },
        },
        responseToRequestId: 'test-request',
      });

      const events = session.events;
      const serverMessages = events.filter((e) => e.type === 'server-message');
      const firstServerMessage = serverMessages[0]!;

      expect(firstServerMessage).toBeDefined();
      expect(
        events.findIndex((e) => e.id === firstServerMessage.id),
      ).toBeGreaterThan(0);

      const mockWrite = vi.fn();
      const { promise: closedPromise, resolve: closeConnection } =
        Promise.withResolvers<void>();

      const resumeContext: ConnectionContext = {
        channelId: 'resume-channel',
        sessionId: session.id,
        transport: 'sse',
        abortSignal: new AbortController().signal,
        waitUntilClosed: closedPromise,
        write: mockWrite,
        lastEventId: firstServerMessage.id,
      };

      const resumePromise = server.resumeMessage(resumeContext);

      await vi.advanceTimersByTimeAsync(100);

      closeConnection();

      await resumePromise;

      expect(mockWrite.mock.calls).toEqual([
        [expect.objectContaining({ result: { final: true } })],
      ]);
    });

    it('should handle pull interval when session store lacks push capability', async () => {
      const pullOnlyStore = {
        ...sessionStore,
        capabilities: { push: false },
      };

      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore: pullOnlyStore,
      });

      const session = await server.initializeSession(
        basicInitParams,
        connectionContext,
      );

      await session.addEvent({
        type: 'client-message',
        message: {
          jsonrpc: JSONRPC_VERSION,
          method: 'resources/list',
          id: 'test-request',
          params: {},
        },
      });

      await session.addEvent({
        type: 'server-message',
        message: {
          jsonrpc: JSONRPC_VERSION,
          id: 'test-request',
          result: { data: 'initial' },
        },
        responseToRequestId: 'test-request',
      });

      await session.addEvent({
        type: 'server-message',
        message: {
          jsonrpc: JSONRPC_VERSION,
          id: 'test-request',
          result: { complete: true },
        },
        responseToRequestId: 'test-request',
      });

      const events = session.events;
      const serverMessages = events.filter((e) => e.type === 'server-message');
      const firstEvent = serverMessages[0]!;

      expect(firstEvent).toBeDefined();

      const mockWrite = vi.fn();
      const { promise: closedPromise, resolve: closeConnection } =
        Promise.withResolvers<void>();

      const resumeContext: ConnectionContext = {
        channelId: 'resume-channel',
        sessionId: session.id,
        transport: 'sse',
        abortSignal: new AbortController().signal,
        waitUntilClosed: closedPromise,
        write: mockWrite,
        lastEventId: firstEvent.id,
      };

      const resumePromise = server.resumeMessage(resumeContext);

      await vi.advanceTimersByTimeAsync(2000);

      closeConnection();
      await resumePromise;

      expect(mockWrite).toHaveBeenCalled();
    });

    it('should handle event replay with push-capable session store', async () => {
      const pushCapableStore = {
        ...sessionStore,
        capabilities: { push: true },
        subscribe: vi.fn(),
      };

      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore: pushCapableStore,
      });

      const session = await server.initializeSession(
        basicInitParams,
        connectionContext,
      );

      await session.addEvent({
        type: 'client-message',
        message: {
          jsonrpc: JSONRPC_VERSION,
          method: 'resources/list',
          id: 'test-request',
          params: {},
        },
      });

      await session.addEvent({
        type: 'server-message',
        message: {
          jsonrpc: JSONRPC_VERSION,
          id: 'test-request',
          result: { resources: [] },
        },
        responseToRequestId: 'test-request',
      });

      const events = session.events;
      const serverMessages = events.filter((e) => e.type === 'server-message');
      const lastEvent = serverMessages[0]!;

      expect(lastEvent).toBeDefined();

      const mockWrite = vi.fn();
      const { promise: closedPromise, resolve: closeConnection } =
        Promise.withResolvers<void>();

      const resumeContext: ConnectionContext = {
        channelId: 'resume-channel',
        sessionId: session.id,
        transport: 'sse',
        abortSignal: new AbortController().signal,
        waitUntilClosed: closedPromise,
        write: mockWrite,
        lastEventId: lastEvent.id,
      };

      const resumePromise = server.resumeMessage(resumeContext);

      await vi.advanceTimersByTimeAsync(100);

      closeConnection();

      await resumePromise;

      expect(pushCapableStore.subscribe).toHaveBeenCalledWith(
        session.id,
        expect.any(Function),
      );
    });

    it('should forward notification events to context.write during SSE stream', async () => {
      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore,
      });

      const session = await server.initializeSession(
        basicInitParams,
        connectionContext,
      );

      const mockWrite = vi.fn();
      const { promise: closedPromise, resolve: closeConnection } =
        Promise.withResolvers<void>();

      const resumeContext: ConnectionContext = {
        channelId: 'sse-channel',
        sessionId: session.id,
        transport: 'sse',
        abortSignal: new AbortController().signal,
        waitUntilClosed: closedPromise,
        write: mockWrite,
      };

      const resumePromise = server.resumeMessage(resumeContext);

      await vi.advanceTimersByTimeAsync(50);

      // trigger a server-initiated notification via tool change
      session.addTool({
        name: 'dynamic-tool',
        description: 'Dynamically added tool',
        inputSchema: {
          type: 'object',
          properties: {},
          required: [],
        },
      });

      await vi.advanceTimersByTimeAsync(50);

      closeConnection();

      await resumePromise;

      expect(mockWrite).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'notifications/tools/list_changed',
        }),
      );
    });
  });

  describe('subscriptions at initialization', () => {
    it('should start a new session without subscriptions', async () => {
      const session = await baseServer.initializeSession(
        basicInitParams,
        connectionContext,
      );

      expect(session.subscriptions).toEqual([]);
    });
  });

  describe('Additional coverage - error paths', () => {
    it('should throw error when sessionId is missing for non-initialize request', async () => {
      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore,
      });

      // Context without sessionId
      const contextWithoutSession: ConnectionContext = {
        channelId: 'test-channel',
        transport: 'http',
        abortSignal: new AbortController().signal,
        waitUntilClosed: Promise.resolve(),
        write: vi.fn(),
        // sessionId is undefined
      };

      // Try to handle a non-initialize request without sessionId (line 798)
      const requestMessage: JsonRpcRequestEnvelope = {
        jsonrpc: JSONRPC_VERSION,
        method: 'resources/list',
        id: 'test-request',
        params: {},
      };

      await expect(
        server.handleMessage(requestMessage, contextWithoutSession),
      ).rejects.toThrow('Session ID is required');
    });

    it('should handle unknown notification method and notify error', async () => {
      const server = new McpServer({
        serverInfo: basicServerInfo,
        sessionStore,
      });

      const session = await server.initializeSession(
        basicInitParams,
        connectionContext,
      );

      const notifySpy = vi.spyOn(session, 'notify');

      const contextWithSession: ConnectionContext = {
        ...connectionContext,
        sessionId: session.id,
      };

      await server.handleMessage(
        unknownNotificationMessage,
        contextWithSession,
      );

      expect(notifySpy).toHaveBeenCalledWith(
        expect.objectContaining({
          error: expect.objectContaining({
            code: expect.any(Number),
            message: expect.stringContaining('Unknown notification'),
          }),
        }),
      );

      notifySpy.mockRestore();
    });
  });
});
