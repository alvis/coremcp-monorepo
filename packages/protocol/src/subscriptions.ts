/**
 * streams of change notifications
 * @see https://modelcontextprotocol.io/specification/2026-07-28/basic/patterns/subscriptions
 */

import type { JsonRpcRequestData, JsonRpcResultData } from '#jsonrpc';

/** change notifications a client opts in to _(since 2026-07-28)_ */
export type SubscriptionFilter = {
  /** receive notifications/tools/list_changed */
  toolsListChanged?: boolean;
  /** receive notifications/prompts/list_changed */
  promptsListChanged?: boolean;
  /** receive notifications/resources/list_changed */
  resourcesListChanged?: boolean;
  /** receive notifications/resources/updated for these uris */
  resourceSubscriptions?: string[];
};

/** request opening a stream of change notifications _(since 2026-07-28)_ */
export interface SubscriptionsListenRequest extends JsonRpcRequestData {
  /** JSON-RPC method name for opening the stream */
  method: 'subscriptions/listen';
  /** parameters choosing what the stream carries */
  params: JsonRpcRequestData & {
    /** notifications wanted on the stream */
    notifications: SubscriptionFilter;
  };
}

/** result a server sends when it ends the stream itself _(since 2026-07-28)_ */
export interface SubscriptionsListenResult extends JsonRpcResultData {}

/** first message on the stream, naming the notifications the server agreed to send _(since 2026-07-28)_ */
export interface SubscriptionsAcknowledgedNotification {
  /** json-rpc method name for acknowledging the stream */
  method: 'notifications/subscriptions/acknowledged';
  /** information about what the stream carries */
  params: {
    /** part of the requested filter the server honours */
    notifications: SubscriptionFilter;
  };
}
