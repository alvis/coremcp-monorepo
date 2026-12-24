import type { Ajv } from 'ajv';

import type { CompleteRequest, CompleteResult } from '#completions';
import type { InitializeRequest, InitializeResult, PingRequest } from '#core';
import type { DiscoverRequest, DiscoverResult } from '#discovery';
import type { ElicitRequest, ElicitResult } from '#elicitation';
import type { JsonRpcMessage } from '#jsonrpc';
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

import type {
  MessageValidator,
  NotificationValidator,
  RequestValidator,
  ResultValidator,
} from './types';

/**
 * creates a message validation function for a specific message type
 * @param ajv AJV instance with loaded schema
 * @param version protocol version for error messages
 * @param name JSON schema definition name
 * @returns validation function that validates and narrows message type
 */
export function createMessageValidator<M>(
  ajv: Ajv,
  version: string,
  name: string,
): MessageValidator<M> {
  return (message: JsonRpcMessage): M => {
    // schemas moved from draft-07 definitions to 2020-12 $defs in 2026-07-28
    const verify =
      ajv.getSchema(`#/definitions/${name}`) ??
      ajv.getSchema(`#/$defs/${name}`);

    if (!verify) {
      throw new Error(`Message type ${name} isn't supported in v${version}`);
    }

    // For result validators, validate just the result content
    // for other validators, validate the entire message
    const result = verify(name.endsWith('Result') ? message.result : message);

    if (!result) {
      const validationMessage = ajv.errorsText(verify.errors);

      throw new Error(`Validation error for ${name}: ${validationMessage}`);
    }

    return message as M;
  };
}

/**
 * creates request validation functions
 * @param ajv AJV instance with loaded schema
 * @param version protocol version for error messages
 * @returns request validation functions
 */
export function createRequestValidators(
  ajv: Ajv,
  version: string,
): RequestValidator {
  const createValidator = <M>(name: string): MessageValidator<M> =>
    createMessageValidator<M>(ajv, version, name);

  return {
    'tools/call': createValidator<CallToolRequest>('CallToolRequest'),
    'completion/complete': createValidator<CompleteRequest>('CompleteRequest'),
    'sampling/createMessage': createValidator<CreateMessageRequest>(
      'CreateMessageRequest',
    ),
    'elicitation/create': createValidator<ElicitRequest>('ElicitRequest'),
    'prompts/get': createValidator<GetPromptRequest>('GetPromptRequest'),
    'initialize': createValidator<InitializeRequest>('InitializeRequest'),
    'prompts/list': createValidator<ListPromptsRequest>('ListPromptsRequest'),
    'resources/templates/list': createValidator<ListResourceTemplatesRequest>(
      'ListResourceTemplatesRequest',
    ),
    'resources/list': createValidator<ListResourcesRequest>(
      'ListResourcesRequest',
    ),
    'roots/list': createValidator<ListRootsRequest>('ListRootsRequest'),
    'tools/list': createValidator<ListToolsRequest>('ListToolsRequest'),
    'ping': createValidator<PingRequest>('PingRequest'),
    'resources/read': createValidator<ReadResourceRequest>(
      'ReadResourceRequest',
    ),
    'logging/setLevel': createValidator<SetLevelRequest>('SetLevelRequest'),
    'resources/subscribe':
      createValidator<SubscribeRequest>('SubscribeRequest'),
    'resources/unsubscribe':
      createValidator<UnsubscribeRequest>('UnsubscribeRequest'),
    'tasks/get': createUnsupportedValidator<GetTaskRequest>(
      version,
      'tasks/get',
    ),
    'tasks/result': createUnsupportedValidator<GetTaskPayloadRequest>(
      version,
      'tasks/result',
    ),
    'tasks/list': createUnsupportedValidator<ListTasksRequest>(
      version,
      'tasks/list',
    ),
    'tasks/cancel': createUnsupportedValidator<CancelTaskRequest>(
      version,
      'tasks/cancel',
    ),
    'server/discover': createValidator<DiscoverRequest>('DiscoverRequest'),
    'subscriptions/listen': createValidator<SubscriptionsListenRequest>(
      'SubscriptionsListenRequest',
    ),
  };
}

/**
 * creates result validation functions
 * @param ajv AJV instance with loaded schema
 * @param version protocol version for error messages
 * @returns result validation functions
 */
export function createResultValidators(
  ajv: Ajv,
  version: string,
): ResultValidator {
  const createValidator = <M>(name: string): MessageValidator<M> =>
    createMessageValidator<M>(ajv, version, name);

  return {
    'tools/call': createValidator<CallToolResult>('CallToolResult'),
    'completion/complete': createValidator<CompleteResult>('CompleteResult'),
    'sampling/createMessage': createValidator<CreateMessageResult>(
      'CreateMessageResult',
    ),
    'elicitation/create': createValidator<ElicitResult>('ElicitResult'),
    'prompts/get': createValidator<GetPromptResult>('GetPromptResult'),
    'initialize': createValidator<InitializeResult>('InitializeResult'),
    'prompts/list': createValidator<ListPromptsResult>('ListPromptsResult'),
    'resources/templates/list': createValidator<ListResourceTemplatesResult>(
      'ListResourceTemplatesResult',
    ),
    'resources/list': createValidator<ListResourcesResult>(
      'ListResourcesResult',
    ),
    'roots/list': createValidator<ListRootsResult>('ListRootsResult'),
    'tools/list': createValidator<ListToolsResult>('ListToolsResult'),
    'resources/read': createValidator<ReadResourceResult>('ReadResourceResult'),
    'tasks/get': createUnsupportedValidator<GetTaskResult>(
      version,
      'tasks/get',
    ),
    'tasks/result': createUnsupportedValidator<GetTaskPayloadResult>(
      version,
      'tasks/result',
    ),
    'tasks/list': createUnsupportedValidator<ListTasksResult>(
      version,
      'tasks/list',
    ),
    'tasks/cancel': createUnsupportedValidator<CancelTaskResult>(
      version,
      'tasks/cancel',
    ),
    'server/discover': createValidator<DiscoverResult>('DiscoverResult'),
    'subscriptions/listen': createValidator<SubscriptionsListenResult>(
      'SubscriptionsListenResult',
    ),
  };
}

/**
 * creates notification validation functions
 * @param ajv AJV instance with loaded schema
 * @param version protocol version for error messages
 * @returns notification validation functions
 */
export function createNotificationValidators(
  ajv: Ajv,
  version: string,
): NotificationValidator {
  const createValidator = <M>(name: string): MessageValidator<M> =>
    createMessageValidator<M>(ajv, version, name);

  return {
    'notifications/cancelled': createValidator<CancelledNotification>(
      'CancelledNotification',
    ),
    'notifications/initialized': createValidator<InitializedNotification>(
      'InitializedNotification',
    ),
    'notifications/message': createValidator<LoggingMessageNotification>(
      'LoggingMessageNotification',
    ),
    'notifications/progress': createValidator<ProgressNotification>(
      'ProgressNotification',
    ),
    'notifications/prompts/list_changed':
      createValidator<PromptListChangedNotification>(
        'PromptListChangedNotification',
      ),
    'notifications/resources/list_changed':
      createValidator<ResourceListChangedNotification>(
        'ResourceListChangedNotification',
      ),
    'notifications/resources/updated':
      createValidator<ResourceUpdatedNotification>(
        'ResourceUpdatedNotification',
      ),
    'notifications/roots/list_changed':
      createValidator<RootsListChangedNotification>(
        'RootsListChangedNotification',
      ),
    'notifications/tools/list_changed':
      createValidator<ToolListChangedNotification>(
        'ToolListChangedNotification',
      ),
    'notifications/elicitation/complete':
      createUnsupportedValidator<ElicitationCompleteNotification>(
        version,
        'notifications/elicitation/complete',
      ),
    'notifications/tasks/status':
      createUnsupportedValidator<TaskStatusNotification>(
        version,
        'notifications/tasks/status',
      ),
    'notifications/subscriptions/acknowledged':
      createValidator<SubscriptionsAcknowledgedNotification>(
        'SubscriptionsAcknowledgedNotification',
      ),
  };
}

/**
 * creates a validator for a method the protocol version does not define
 * @param version protocol version for error messages
 * @param method method the version lacks
 * @returns validation function that always rejects the message
 */
function createUnsupportedValidator<M>(
  version: string,
  method: string,
): MessageValidator<M> {
  return () => {
    throw new Error(`Message type ${method} isn't supported in v${version}`);
  };
}
