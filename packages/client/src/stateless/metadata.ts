/**
 * metadata a request carries when there is no session to remember it
 * @module
 */

import { META_KEYS, STATELESS_PROTOCOL_VERSIONS } from '@coremcp/protocol';

import type {
  ClientCapabilities,
  Implementation,
  JsonRpcRequestData,
  McpLogLevel,
} from '@coremcp/protocol';

/** newest protocol version that needs no session */
export const STATELESS_VERSION = STATELESS_PROTOCOL_VERSIONS[0];

/** who a request comes from and what its sender can do */
export interface ClientIdentity {
  /** name and version of the client */
  clientInfo: Implementation;
  /** capabilities the client offers to the server */
  capabilities: ClientCapabilities;
}

/**
 * describes the client in the form every stateless request carries
 * @param client identity and capabilities of the client
 * @param logLevel lowest severity of log messages wanted, none when omitted
 * @returns metadata to send with a request
 */
export function createRequestMetadata(
  client: ClientIdentity,
  logLevel?: McpLogLevel,
): NonNullable<JsonRpcRequestData['_meta']> {
  return {
    [META_KEYS.PROTOCOL_VERSION]: STATELESS_VERSION,
    [META_KEYS.CLIENT_INFO]: client.clientInfo,
    [META_KEYS.CLIENT_CAPABILITIES]: toStatelessCapabilities(
      client.capabilities,
    ),
    ...(logLevel && { [META_KEYS.LOG_LEVEL]: logLevel }),
  };
}

/**
 * leaves out what a client can only offer within a session
 * @param capabilities everything the client can do
 * @returns capabilities that still mean something without a session
 */
function toStatelessCapabilities(
  capabilities: ClientCapabilities,
): ClientCapabilities {
  const { tasks: _tasks, roots, ...others } = capabilities;

  return { ...others, ...(roots && { roots: {} }) };
}
