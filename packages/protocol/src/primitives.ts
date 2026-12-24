import type { JSONSchemaType } from 'ajv';

import type { JsonifibleObject, JsonValue } from '#json';

/** schema type definition for json values */
export type JsonSchema = JSONSchemaType<JsonValue>;

/**
 * common types and primitives shared across mcp methods
 * based on mcp specification 2025-11-25
 * @see https://modelcontextprotocol.io/specification/2025-11-25/basic
 */

/** unique identifier for json-rpc requests and responses _(since 2024-11-05)_ */
export type RequestId = string | number;
/** opaque token that associates progress notifications with their originating request _(since 2024-11-05)_ */
export type ProgressToken = string | number;
/** opaque pagination token for continuing paginated requests _(since 2024-11-05)_ */
export type Cursor = string;
/** participant role in conversations and message exchanges _(since 2024-11-05)_ */
export type Role = 'user' | 'assistant';
/** severity levels for log messages following rfc 5424 syslog standards _(since 2024-11-05)_ */
export type McpLogLevel =
  | 'emergency'
  | 'alert'
  | 'critical'
  | 'error'
  | 'warning'
  | 'notice'
  | 'info'
  | 'debug';

/** information about an mcp implementation (client or server) _(since 2024-11-05)_ */
export type Icon = {
  /** uri pointing at an icon resource or data uri */
  src: string;
  /** optional MIME type override */
  mimeType?: string;
  /** supported icon sizes in WxH format or "any" */
  sizes?: string[];
  /** theme the icon is optimized for */
  theme?: 'light' | 'dark';
};

/** information about an mcp implementation (client or server) _(since 2024-11-05)_ */
export type Implementation = {
  /** programmatic identifier for the implementation */
  name: string;
  /** version string of the implementation */
  version: string;
  /** human-readable display name for ui contexts _(since 2025-06-18)_ */
  title?: string;
  /** human-readable description of the implementation _(since 2025-11-25)_ */
  description?: string;
  /** optional implementation website URL _(since 2025-11-25)_ */
  websiteUrl?: string;
  /** optionally-sized icons for UI display _(since 2025-11-25)_ */
  icons?: Icon[];
};

/** metadata hints for clients about how to handle content and data _(since 2024-11-05)_ */
export type Annotations = {
  /** intended recipients of this content (user, assistant, or both) */
  audience?: Role[];
  /** iso 8601 timestamp when the content was last modified _(since 2025-06-18)_ */
  lastModified?: string;
  /** importance level from 0 (least) to 1 (most important) */
  priority?: number;
};

/** features and functionality supported by an mcp client _(since 2024-11-05)_ */
export type ClientCapabilities = {
  /** optional protocol extensions with their settings, keyed by extension identifier _(since 2026-07-28)_ */
  extensions?: Record<string, JsonifibleObject>;
  /** support for requesting additional user input _(since 2025-06-18)_ */
  elicitation?: {
    /** support for in-client form based elicitation */
    form?: Record<string, never>;
    /** support for URL based elicitation */
    url?: Record<string, never>;
  };
  /** filesystem root access capabilities */
  roots?: {
    /** whether client supports notifications when roots list changes */
    listChanged?: boolean;
  };
  /** support for llm sampling and message generation requests */
  sampling?: {
    /** support for includeContext beyond the default "none" */
    context?: Record<string, never>;
    /** support for tools and toolChoice in sampling requests */
    tools?: Record<string, never>;
  };
  /** support for task-augmented requests */
  tasks?: {
    /** support for tasks/list */
    list?: Record<string, never>;
    /** support for tasks/cancel */
    cancel?: Record<string, never>;
    /** per-request task augmentation support */
    requests?: {
      sampling?: {
        createMessage?: Record<string, never>;
      };
      elicitation?: {
        create?: Record<string, never>;
      };
    };
  };
};

/** features and functionality provided by an mcp server _(since 2024-11-05)_ */
export type ServerCapabilities = {
  /** support for argument autocompletion suggestions _(since 2025-03-26)_ */
  completions?: JsonifibleObject;
  /** optional protocol extensions with their settings, keyed by extension identifier _(since 2026-07-28)_ */
  extensions?: Record<string, JsonifibleObject>;
  /** non-standard capabilities specific to this server implementation */
  experimental?: Record<string, JsonifibleObject>;
  /** support for sending log messages to the client */
  logging?: JsonifibleObject;
  /** prompt template capabilities */
  prompts?: {
    /** whether server sends notifications when prompt list changes */
    listChanged?: boolean;
  };
  /** resource access capabilities */
  resources?: {
    /** whether server sends notifications when resource list changes */
    listChanged?: boolean;
    /** whether server supports resource update subscriptions */
    subscribe?: boolean;
  };
  /** tool execution capabilities */
  tools?: {
    /** whether server sends notifications when tool list changes */
    listChanged?: boolean;
  };
  /** support for task-augmented requests */
  tasks?: {
    /** support for tasks/list */
    list?: JsonifibleObject;
    /** support for tasks/cancel */
    cancel?: JsonifibleObject;
    /** per-request task augmentation support */
    requests?: {
      tools?: {
        call?: JsonifibleObject;
      };
    };
  };
};

/** error types that can occur during mcp operations _(custom extension)_ */
export interface McpError extends Error {
  /** error code following json-rpc 2.0 error code conventions */
  code: number;
  /** additional error data */
  data?: unknown;
  /** session id where the error occurred */
  sessionId?: string;
  /** request id that caused the error */
  requestId?: string;
}

/** standard mcp error codes _(custom extension)_ */
export const MCP_ERROR_CODES = {
  /** invalid json was received */
  PARSE_ERROR: -32_700,
  /** invalid request object */
  INVALID_REQUEST: -32_600,
  /** method does not exist */
  METHOD_NOT_FOUND: -32_601,
  /** invalid method parameters */
  INVALID_PARAMS: -32_602,
  /** internal server error */
  INTERNAL_ERROR: -32_603,
  /** tool execution failed */
  TOOL_ERROR: -32_000,
  /** resource not found */
  RESOURCE_NOT_FOUND: -32_001,
  /** authentication required */
  AUTHENTICATION_REQUIRED: -32_002,
  /** insufficient permissions */
  AUTHORIZATION_FAILED: -32_003,
  /** session expired or invalid */
  SESSION_INVALID: -32_004,
  /** rate limit exceeded */
  RATE_LIMITED: -32_005,
  /** http headers do not match the request body _(since 2026-07-28)_ */
  HEADER_MISMATCH: -32_020,
  /** request needs a capability the client did not declare _(since 2026-07-28)_ */
  MISSING_CLIENT_CAPABILITY: -32_021,
  /** protocol version of the request is not supported _(since 2026-07-28)_ */
  UNSUPPORTED_PROTOCOL_VERSION: -32_022,
} as const;

/** type for mcp error code values _(custom extension)_ */
export type McpErrorCode =
  (typeof MCP_ERROR_CODES)[keyof typeof MCP_ERROR_CODES];

/** negotiated capabilities between mcp client and server _(custom extension)_ */
export interface Capability {
  /** capabilities supported by the mcp client */
  client: ClientCapabilities;
  /** capabilities supported by the mcp server */
  server: ServerCapabilities;
}
