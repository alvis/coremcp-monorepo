/**
 * standard setup helpers for each test directory
 *
 * provides consistent context creation and teardown patterns for
 * server-transport and client-connector test suites.
 */

import { HttpMcpConnector } from '@coremcp/client-http';
import { StdioConnector } from '@coremcp/client-stdio';

import {
  CLIENT_INFO,
  getStdioServerConfig,
  killServer,
  killTestServer,
  spawnHttpServer,
  spawnHttpTestServer,
  waitForHttpTestServer,
  waitForServer,
} from './index';
import { EVERYTHING_SERVER_PATH } from './server-spawner';

import type { ChildProcess } from 'node:child_process';

import type { OnNotification, OnRequest, ProtocolMode } from '@coremcp/client';
import type { ClientCapabilities } from '@coremcp/protocol';

// TYPES //

/** context for client-side HTTP tests using HttpMcpConnector */
export interface ClientHttpContext {
  /** spawned HTTP server process, undefined when using a shared server */
  serverProcess: ChildProcess | undefined;
  /** configured HttpMcpConnector instance */
  connector: HttpMcpConnector;
  /** base URL of the server */
  baseUrl: string;
  /** tears down the context by disconnecting and killing the server if spawned */
  teardown: () => Promise<void>;
}

/** context for client-side stdio tests using StdioConnector */
export interface ClientStdioContext {
  /** configured StdioConnector instance */
  connector: StdioConnector;
  /** tears down the context by disconnecting */
  teardown: () => Promise<void>;
}

/** context for server-side HTTP tests using HttpMcpConnector */
export interface ServerHttpClientContext {
  /** spawned HTTP test server process (undefined when using custom fetch) */
  serverProcess: ChildProcess | undefined;
  /** configured HttpMcpConnector instance */
  connector: HttpMcpConnector;
  /** base URL of the test server */
  baseUrl: string;
  /** MCP endpoint URL */
  mcpEndpoint: string;
  /** health check endpoint URL */
  healthEndpoint: string;
  /** tears down the context by disconnecting and killing the server */
  teardown: () => Promise<void>;
}

/** context for server-side stdio tests using StdioConnector */
export interface ServerStdioClientContext {
  /** configured StdioConnector instance */
  connector: StdioConnector;
  /** tears down the context by disconnecting */
  teardown: () => Promise<void>;
}

/** options for creating a server HTTP client context */
export interface ServerHttpClientContextOptions {
  /** client capabilities to advertise during initialization */
  capabilities?: ClientCapabilities;
  /** handler for server-to-client requests */
  onRequest?: OnRequest;
  /** handler for server notifications */
  onNotification?: OnNotification;
  /** custom fetch function (for undici interceptors) */
  fetch?: typeof globalThis.fetch;
  /** port of an existing server to connect to instead of spawning a new one */
  port?: number;
  /** generation of the protocol to speak, with a session unless stated otherwise */
  protocol?: ProtocolMode;
}

/** options for creating a server stdio client context */
export interface ServerStdioClientContextOptions {
  /** client capabilities to advertise during initialization */
  capabilities?: ClientCapabilities;
  /** handler for server-to-client requests */
  onRequest?: OnRequest;
  /** handler for server notifications */
  onNotification?: OnNotification;
  /** generation of the protocol to speak, with a session unless stated otherwise */
  protocol?: ProtocolMode;
}

/** options for creating client HTTP or stdio test contexts */
export interface ClientContextOptions {
  /** unique name for the connector instance */
  name?: string;
  /** client capabilities to advertise during initialization */
  capabilities?: ClientCapabilities;
  /** handler for server-to-client requests */
  onRequest?: OnRequest;
  /** port of an existing server to connect to instead of spawning a new one */
  port?: number;
}

/** no-op token store for anonymous HTTP connections */
interface NoOpTokenStore {
  getAccessToken: () => Promise<null>;
  getRefreshToken: () => Promise<null>;
  setTokens: () => Promise<void>;
  getTokenExpiration: () => Promise<null>;
  clearTokens: () => Promise<void>;
}

// HELPERS //

/**
 * creates a no-op token store for anonymous mode testing
 * @returns token store that returns null for all operations
 */
function createNoOpTokenStore(): NoOpTokenStore {
  return {
    getAccessToken: async () => null,
    getRefreshToken: async () => null,
    setTokens: async () => undefined,
    getTokenExpiration: async () => null,
    clearTokens: async () => undefined,
  };
}

// CONTEXT FACTORY FUNCTIONS //

/**
 * creates a client HTTP context for testing HttpMcpConnector against server-everything
 *
 * spawns a server-everything HTTP server and creates a configured HttpMcpConnector.
 * the caller must call connector.connect() and is responsible for calling teardown.
 * @param options configuration for the client context
 * @returns client HTTP context with connector, server process, and teardown
 */
export async function createClientHttpContext(
  options: ClientContextOptions = {},
): Promise<ClientHttpContext> {
  const {
    name,
    capabilities = { roots: { listChanged: true } },
    onRequest,
    port: providedPort,
  } = options;

  // when a port is provided, connect to the existing shared server
  // otherwise, spawn a dedicated server-everything process
  const serverInfo = providedPort
    ? { process: undefined, port: providedPort }
    : await spawnHttpServer();

  const serverProcess = serverInfo.process;
  const baseUrl = `http://localhost:${serverInfo.port}`;
  const mcpEndpoint = `${baseUrl}/mcp`;

  if (!providedPort) {
    await waitForServer(mcpEndpoint);
  }

  const connector = new HttpMcpConnector({
    name: name ?? 'everything-server',
    url: mcpEndpoint,
    clientInfo: CLIENT_INFO,
    capabilities,
    onRequest,
    oauth: {
      onAuth: async () => {
        throw new Error('OAuth not expected for anonymous server');
      },
      tokenStore: createNoOpTokenStore(),
      redirectUri: `${baseUrl}/callback`,
    },
  });

  const teardown = async (): Promise<void> => {
    await connector.disconnect();

    if (serverProcess) {
      await killServer(serverProcess);
    }
  };

  return {
    serverProcess,
    connector,
    baseUrl,
    teardown,
  };
}

/**
 * creates a client stdio context for testing StdioConnector against server-everything
 *
 * provides a configured StdioConnector that spawns the external server-everything
 * in stdio mode. this ensures client-connector-stdio tests exercise the
 * same reference server as client-connector-http tests.
 * the caller must call connector.connect() and is responsible for calling teardown.
 * @param options configuration for the client context
 * @returns client stdio context with connector and teardown
 */
export function createClientStdioContext(
  options: ClientContextOptions = {},
): ClientStdioContext {
  const {
    name,
    capabilities = { roots: { listChanged: true } },
    onRequest,
  } = options;

  const connector = new StdioConnector({
    name: name ?? 'everything-server',
    command: process.execPath,
    args: [EVERYTHING_SERVER_PATH, 'stdio'],
    clientInfo: CLIENT_INFO,
    capabilities,
    onRequest,
  });

  const teardown = async (): Promise<void> => {
    await connector.disconnect();
  };

  return {
    connector,
    teardown,
  };
}

/**
 * creates a server HTTP client context for testing the coremcp HTTP transport
 *
 * spawns a coremcp test HTTP server and creates a configured HttpMcpConnector.
 * the caller must call connector.connect() and is responsible for calling teardown.
 * @param options configuration for the server HTTP client context
 * @returns server HTTP client context with connector, server process, and teardown
 */
export async function createServerHttpClientContext(
  options: ServerHttpClientContextOptions = {},
): Promise<ServerHttpClientContext> {
  const {
    capabilities = { roots: { listChanged: true } },
    onRequest,
    onNotification,
    fetch: customFetch,
    port: providedPort,
    protocol = 'session',
  } = options;

  // when a custom fetch is provided (e.g. undici MockAgent interceptors),
  // skip spawning a real server process -- the fetch layer handles all requests.
  // when a port is provided, connect to the existing shared server
  // otherwise, spawn a dedicated test server process
  const serverInfo = customFetch
    ? { process: undefined, port: 0 }
    : providedPort
      ? { process: undefined, port: providedPort }
      : await spawnHttpTestServer();

  const serverProcess = serverInfo.process;
  const baseUrl = customFetch
    ? 'http://localhost:0'
    : `http://localhost:${serverInfo.port}`;
  const mcpEndpoint = `${baseUrl}/mcp`;
  const healthEndpoint = `${baseUrl}/health`;

  if (!customFetch && !providedPort) {
    await waitForHttpTestServer(healthEndpoint);
  }

  const connector = new HttpMcpConnector({
    name: 'test-server',
    url: mcpEndpoint,
    clientInfo: CLIENT_INFO,
    capabilities,
    onRequest,
    onNotification,
    protocol,
    fetch: customFetch,
    oauth: {
      onAuth: async () => {
        throw new Error('OAuth not expected for anonymous test server');
      },
      tokenStore: createNoOpTokenStore(),
      redirectUri: `${baseUrl}/callback`,
    },
  });

  const teardown = async (): Promise<void> => {
    await connector.disconnect();

    if (serverProcess) {
      await killTestServer(serverProcess);
    }
  };

  return {
    serverProcess,
    connector,
    baseUrl,
    mcpEndpoint,
    healthEndpoint,
    teardown,
  };
}

/**
 * creates a server stdio client context for testing the coremcp stdio transport
 *
 * provides a configured StdioConnector that spawns the coremcp test server via stdio.
 * the caller must call connector.connect() and is responsible for calling teardown.
 * @param options configuration for the server stdio client context
 * @returns server stdio client context with connector and teardown
 */
export function createServerStdioClientContext(
  options: ServerStdioClientContextOptions = {},
): ServerStdioClientContext {
  const {
    capabilities = { roots: { listChanged: true } },
    onRequest,
    onNotification,
    protocol = 'session',
  } = options;

  const config = getStdioServerConfig();

  const connector = new StdioConnector({
    name: 'test-server',
    command: config.command,
    args: config.args,
    clientInfo: CLIENT_INFO,
    capabilities,
    onRequest,
    onNotification,
    protocol,
  });

  const teardown = async (): Promise<void> => {
    await connector.disconnect();
  };

  return {
    connector,
    teardown,
  };
}
