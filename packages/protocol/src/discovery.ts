/**
 * discovery of a server's versions, capabilities and identity
 * @see https://modelcontextprotocol.io/specification/2026-07-28/server/discover
 */

import type { CacheHint } from '#caching';
import type { JsonRpcRequestData, JsonRpcResultData } from '#jsonrpc';
import type { ServerCapabilities } from '#primitives';

/** request asking what a server supports, answered without any handshake _(since 2026-07-28)_ */
export interface DiscoverRequest extends JsonRpcRequestData {
  /** JSON-RPC method name for discovery */
  method: 'server/discover';
  /** carries nothing beyond the request metadata */
  params: JsonRpcRequestData;
}

/** server response describing what it supports _(since 2026-07-28)_ */
export interface DiscoverResult extends JsonRpcResultData, Partial<CacheHint> {
  /** protocol versions the client may choose from */
  supportedVersions: string[];
  /** features and functionality this server provides */
  capabilities: ServerCapabilities;
  /** optional usage instructions for LLMs about how to use this server */
  instructions?: string;
}
