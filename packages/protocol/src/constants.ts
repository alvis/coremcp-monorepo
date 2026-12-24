/** versions that carry their metadata on every request and need no handshake */
export const STATELESS_PROTOCOL_VERSIONS = ['2026-07-28'] as const;

/** versions that open a session with an initialize handshake */
export const SESSION_PROTOCOL_VERSIONS = [
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
] as const;

/** every mcp protocol version this package has types and validators for, newest first */
export const SUPPORTED_PROTOCOL_VERSIONS = [
  ...STATELESS_PROTOCOL_VERSIONS,
  ...SESSION_PROTOCOL_VERSIONS,
] as const;

/** newest protocol version supported by this package */
export const LATEST_PROTOCOL_VERSION = STATELESS_PROTOCOL_VERSIONS[0];

/** newest protocol version that opens with an initialize handshake */
export const LATEST_SESSION_PROTOCOL_VERSION = SESSION_PROTOCOL_VERSIONS[0];

/** reserved `_meta` keys carrying protocol metadata _(since 2026-07-28)_ */
export const META_KEYS = {
  /** protocol version a request is written for */
  PROTOCOL_VERSION: 'io.modelcontextprotocol/protocolVersion',
  /** name and version of the client sending a request */
  CLIENT_INFO: 'io.modelcontextprotocol/clientInfo',
  /** capabilities the client offers for a request */
  CLIENT_CAPABILITIES: 'io.modelcontextprotocol/clientCapabilities',
  /** lowest severity of log messages wanted for a request */
  LOG_LEVEL: 'io.modelcontextprotocol/logLevel',
  /** name and version of the server sending a result */
  SERVER_INFO: 'io.modelcontextprotocol/serverInfo',
  /** id of the subscriptions/listen request a notification belongs to */
  SUBSCRIPTION_ID: 'io.modelcontextprotocol/subscriptionId',
} as const;
