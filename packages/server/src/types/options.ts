import type { Log, SessionStore } from '@coremcp/core';
import type {
  CacheHint,
  Implementation,
  Prompt,
  Resource,
  ResourceTemplate,
  Tool,
} from '@coremcp/protocol';

import type { ServerRequestHandler } from './handler';

/** configuration options for initializing an mcp server instance */
export interface McpServerOptions {
  /** server application information including name and version */
  serverInfo: Implementation;
  /** optional session storage backend for persisting session state */
  sessionStore?: SessionStore;
  /** logs server operations */
  log?: Log;
  /** default set of tools available to all clients */
  tools?: Tool[];
  /** default set of prompts available to all clients */
  prompts?: Prompt[];
  /** default set of resources available to all clients */
  resources?: Resource[];
  /** default set of resource templates available to all clients */
  resourceTemplates?: ResourceTemplate[];
  /** optional usage instructions for the server */
  instructions?: string;
  /**
   * how long clients may reuse what the server says about itself.
   *
   * covers discovery and the tool, prompt and resource lists since protocol
   * version 2026-07-28. a handler can give its own hint in its result.
   * by default nothing is cached.
   */
  cacheHint?: CacheHint;
  /** handles dynamic MCP method processing */
  handlers?: Partial<ServerRequestHandler>;
  /**
   * custom session ID generator function.
   *
   * if not provided, uses default Base62 UUID generation.
   * generator errors fall back to default with warning logs.
   */
  sessionIdGenerator?: () => string;
  /**
   * lifecycle callback invoked after session successfully initialized.
   *
   * receives session ID and user ID (if authenticated). errors in callback
   * do not affect session creation. async callbacks are fire-and-forget.
   */
  onSessionInitialized?: (sessionId: string, userId?: string) => Promise<void>;
}
