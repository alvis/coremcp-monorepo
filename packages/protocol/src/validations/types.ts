import type { CompleteRequest, CompleteResult } from '#completions';
import type { InitializeRequest, InitializeResult, PingRequest } from '#core';
import type { DiscoverRequest, DiscoverResult } from '#discovery';
import type { ElicitRequest, ElicitResult } from '#elicitation';
import type { InputRequiredResult } from '#input-required';
import type {
  JsonRpcMessage,
  JsonRpcNotificationData,
  JsonRpcRequestData,
  JsonRpcResultData,
} from '#jsonrpc';
import type { SetLevelRequest } from '#logging';
import type {
  CancelledNotification,
  ElicitationCompleteNotification,
  InitializedNotification,
  LoggingMessageNotification,
  ProgressNotification,
  PromptListChangedNotification,
  ResourceListChangedNotification,
  ResourceUpdatedNotification,
  RootsListChangedNotification,
  TaskStatusNotification,
  ToolListChangedNotification,
} from '#notifications';
import type {
  GetPromptRequest,
  GetPromptResult,
  ListPromptsRequest,
  ListPromptsResult,
} from '#prompts';
import type {
  ListResourceTemplatesRequest,
  ListResourceTemplatesResult,
  ListResourcesRequest,
  ListResourcesResult,
  ReadResourceRequest,
  ReadResourceResult,
  SubscribeRequest,
  UnsubscribeRequest,
} from '#resources';
import type { ListRootsRequest, ListRootsResult } from '#roots';
import type { CreateMessageRequest, CreateMessageResult } from '#sampling';
import type {
  SubscriptionsAcknowledgedNotification,
  SubscriptionsListenRequest,
  SubscriptionsListenResult,
} from '#subscriptions';
import type {
  CancelTaskRequest,
  CancelTaskResult,
  GetTaskPayloadRequest,
  GetTaskPayloadResult,
  GetTaskRequest,
  GetTaskResult,
  ListTasksRequest,
  ListTasksResult,
} from '#tasks';
import type {
  CallToolRequest,
  CallToolResult,
  ListToolsRequest,
  ListToolsResult,
} from '#tools';

/** type definition for message validation functions */
export type MessageValidator<M> = (message: JsonRpcMessage) => M;

/* eslint-disable @typescript-eslint/naming-convention */
/** validation functions for all mcp request types */
export interface RequestValidator {
  'tools/call': MessageValidator<CallToolRequest>;
  'completion/complete': MessageValidator<CompleteRequest>;
  'sampling/createMessage': MessageValidator<CreateMessageRequest>;
  'elicitation/create': MessageValidator<ElicitRequest>;
  'prompts/get': MessageValidator<GetPromptRequest>;
  'initialize': MessageValidator<InitializeRequest>;
  'prompts/list': MessageValidator<ListPromptsRequest>;
  'resources/templates/list': MessageValidator<ListResourceTemplatesRequest>;
  'resources/list': MessageValidator<ListResourcesRequest>;
  'roots/list': MessageValidator<ListRootsRequest>;
  'tools/list': MessageValidator<ListToolsRequest>;
  'ping': MessageValidator<PingRequest>;
  'resources/read': MessageValidator<ReadResourceRequest>;
  'logging/setLevel': MessageValidator<SetLevelRequest>;
  'resources/subscribe': MessageValidator<SubscribeRequest>;
  'resources/unsubscribe': MessageValidator<UnsubscribeRequest>;
  'tasks/get': MessageValidator<GetTaskRequest>;
  'tasks/result': MessageValidator<GetTaskPayloadRequest>;
  'tasks/list': MessageValidator<ListTasksRequest>;
  'tasks/cancel': MessageValidator<CancelTaskRequest>;
  'server/discover': MessageValidator<DiscoverRequest>;
  'subscriptions/listen': MessageValidator<SubscriptionsListenRequest>;
  [method: string]: MessageValidator<JsonRpcRequestData> | undefined;
}

/** validation functions for all mcp result types */
export interface ResultValidator {
  'tools/call': MessageValidator<CallToolResult | InputRequiredResult>;
  'completion/complete': MessageValidator<CompleteResult>;
  'sampling/createMessage': MessageValidator<CreateMessageResult>;
  'elicitation/create': MessageValidator<ElicitResult>;
  'prompts/get': MessageValidator<GetPromptResult | InputRequiredResult>;
  'initialize': MessageValidator<InitializeResult>;
  'prompts/list': MessageValidator<ListPromptsResult>;
  'resources/templates/list': MessageValidator<ListResourceTemplatesResult>;
  'resources/list': MessageValidator<ListResourcesResult>;
  'roots/list': MessageValidator<ListRootsResult>;
  'tools/list': MessageValidator<ListToolsResult>;
  'resources/read': MessageValidator<ReadResourceResult | InputRequiredResult>;
  'tasks/get': MessageValidator<GetTaskResult>;
  'tasks/result': MessageValidator<GetTaskPayloadResult>;
  'tasks/list': MessageValidator<ListTasksResult>;
  'tasks/cancel': MessageValidator<CancelTaskResult>;
  'server/discover': MessageValidator<DiscoverResult>;
  'subscriptions/listen': MessageValidator<SubscriptionsListenResult>;
  [method: string]: MessageValidator<JsonRpcResultData> | undefined;
}

/** validation functions for all mcp notification types */
export interface NotificationValidator {
  'notifications/cancelled': MessageValidator<CancelledNotification>;
  'notifications/initialized': MessageValidator<InitializedNotification>;
  'notifications/message': MessageValidator<LoggingMessageNotification>;
  'notifications/progress': MessageValidator<ProgressNotification>;
  'notifications/prompts/list_changed': MessageValidator<PromptListChangedNotification>;
  'notifications/resources/list_changed': MessageValidator<ResourceListChangedNotification>;
  'notifications/resources/updated': MessageValidator<ResourceUpdatedNotification>;
  'notifications/roots/list_changed': MessageValidator<RootsListChangedNotification>;
  'notifications/tools/list_changed': MessageValidator<ToolListChangedNotification>;
  'notifications/elicitation/complete': MessageValidator<ElicitationCompleteNotification>;
  'notifications/tasks/status': MessageValidator<TaskStatusNotification>;
  'notifications/subscriptions/acknowledged': MessageValidator<SubscriptionsAcknowledgedNotification>;

  [method: string]:
    | MessageValidator<{
        method: string;
        params?: JsonRpcNotificationData;
      }>
    | undefined;
}

/* eslint-enable @typescript-eslint/naming-convention */

/** combined interface containing all message validation functions */
export interface VersionedValidator {
  /** validators for request envelopes keyed by method */
  requests: RequestValidator;
  /** validators for results keyed by the method they answer */
  results: ResultValidator;
  /** validators for notification envelopes keyed by method */
  notifications: NotificationValidator;
}
