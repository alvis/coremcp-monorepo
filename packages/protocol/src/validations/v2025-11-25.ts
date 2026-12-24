import {
  assertNumber,
  assertObject,
  assertString,
  assertTaskShape,
  createAssertionValidator,
} from './assertions';

import type { InitializeRequest, InitializeResult } from '#core';
import type { ElicitRequest, ElicitResult } from '#elicitation';
import type {
  ElicitationCompleteNotification,
  TaskStatusNotification,
} from '#notifications';
import type { CreateMessageRequest, CreateMessageResult } from '#sampling';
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
import type { CallToolRequest } from '#tools';

import type { VersionedValidator } from './types';

const validateInitializeRequest = createAssertionValidator<InitializeRequest>(
  (message) => {
    assertObject(message, 'InitializeRequest');
    if (message.method !== 'initialize') {
      throw new Error('Validation error for InitializeRequest: wrong method');
    }
    assertObject(message.params, 'InitializeRequest.params');
    assertString(
      message.params.protocolVersion,
      'InitializeRequest.params.protocolVersion',
    );
    assertObject(
      message.params.clientInfo,
      'InitializeRequest.params.clientInfo',
    );
    assertString(
      message.params.clientInfo.name,
      'InitializeRequest.params.clientInfo.name',
    );
    assertString(
      message.params.clientInfo.version,
      'InitializeRequest.params.clientInfo.version',
    );
  },
);

const validateInitializeResult = createAssertionValidator<InitializeResult>(
  (message) => {
    assertObject(message.result, 'InitializeResult');
    assertString(
      message.result.protocolVersion,
      'InitializeResult.protocolVersion',
    );
    assertObject(message.result.serverInfo, 'InitializeResult.serverInfo');
    assertString(
      message.result.serverInfo.name,
      'InitializeResult.serverInfo.name',
    );
    assertString(
      message.result.serverInfo.version,
      'InitializeResult.serverInfo.version',
    );
  },
);

const validateCallToolRequest = createAssertionValidator<CallToolRequest>(
  (message) => {
    assertObject(message, 'CallToolRequest');
    if (message.method !== 'tools/call') {
      throw new Error('Validation error for CallToolRequest: wrong method');
    }
    assertObject(message.params, 'CallToolRequest.params');
    assertString(message.params.name, 'CallToolRequest.params.name');
  },
);

const validateCreateMessageRequest =
  createAssertionValidator<CreateMessageRequest>((message) => {
    assertObject(message, 'CreateMessageRequest');
    if (message.method !== 'sampling/createMessage') {
      throw new Error(
        'Validation error for CreateMessageRequest: wrong method',
      );
    }
    assertObject(message.params, 'CreateMessageRequest.params');
    if (!Array.isArray(message.params.messages)) {
      throw new TypeError(
        'Validation error for CreateMessageRequest.params.messages: must be an array',
      );
    }
    assertNumber(
      message.params.maxTokens,
      'CreateMessageRequest.params.maxTokens',
    );
  });

const validateCreateMessageResult =
  createAssertionValidator<CreateMessageResult>((message) => {
    assertObject(message.result, 'CreateMessageResult');
    assertString(message.result.model, 'CreateMessageResult.model');
    assertString(message.result.role, 'CreateMessageResult.role');

    if (!('content' in message.result)) {
      throw new Error(
        'Validation error for CreateMessageResult.content: missing',
      );
    }
  });

const validateElicitRequest = createAssertionValidator<ElicitRequest>(
  (message) => {
    assertObject(message, 'ElicitRequest');
    if (message.method !== 'elicitation/create') {
      throw new Error('Validation error for ElicitRequest: wrong method');
    }
    assertObject(message.params, 'ElicitRequest.params');
    assertString(message.params.message, 'ElicitRequest.params.message');

    if (message.params.mode === 'url') {
      assertString(
        message.params.elicitationId,
        'ElicitRequest.params.elicitationId',
      );
      assertString(message.params.url, 'ElicitRequest.params.url');
    } else {
      assertObject(
        message.params.requestedSchema,
        'ElicitRequest.params.requestedSchema',
      );
    }
  },
);

const validateElicitResult = createAssertionValidator<ElicitResult>(
  (message) => {
    assertObject(message.result, 'ElicitResult');
    assertString(message.result.action, 'ElicitResult.action');
  },
);

const validateGetTaskRequest = createAssertionValidator<GetTaskRequest>(
  (message) => {
    assertObject(message, 'GetTaskRequest');
    if (message.method !== 'tasks/get') {
      throw new Error('Validation error for GetTaskRequest: wrong method');
    }
    assertObject(message.params, 'GetTaskRequest.params');
    assertString(message.params.taskId, 'GetTaskRequest.params.taskId');
  },
);

const validateGetTaskResult = createAssertionValidator<GetTaskResult>(
  (message) => {
    assertTaskShape(message.result, 'GetTaskResult');
  },
);

const validateGetTaskPayloadRequest =
  createAssertionValidator<GetTaskPayloadRequest>((message) => {
    assertObject(message, 'GetTaskPayloadRequest');
    if (message.method !== 'tasks/result') {
      throw new Error(
        'Validation error for GetTaskPayloadRequest: wrong method',
      );
    }
    assertObject(message.params, 'GetTaskPayloadRequest.params');
    assertString(message.params.taskId, 'GetTaskPayloadRequest.params.taskId');
  });

const validateGetTaskPayloadResult =
  createAssertionValidator<GetTaskPayloadResult>((message) => {
    assertObject(message.result, 'GetTaskPayloadResult');
  });

const validateListTasksRequest = createAssertionValidator<ListTasksRequest>(
  (message) => {
    assertObject(message, 'ListTasksRequest');
    if (message.method !== 'tasks/list') {
      throw new Error('Validation error for ListTasksRequest: wrong method');
    }
    if (message.params !== undefined) {
      assertObject(message.params, 'ListTasksRequest.params');
    }
  },
);

const validateListTasksResult = createAssertionValidator<ListTasksResult>(
  (message) => {
    assertObject(message.result, 'ListTasksResult');
    if (!Array.isArray(message.result.tasks)) {
      throw new TypeError(
        'Validation error for ListTasksResult.tasks: must be an array',
      );
    }
  },
);

const validateCancelTaskRequest = createAssertionValidator<CancelTaskRequest>(
  (message) => {
    assertObject(message, 'CancelTaskRequest');
    if (message.method !== 'tasks/cancel') {
      throw new Error('Validation error for CancelTaskRequest: wrong method');
    }
    assertObject(message.params, 'CancelTaskRequest.params');
    assertString(message.params.taskId, 'CancelTaskRequest.params.taskId');
  },
);

const validateCancelTaskResult = createAssertionValidator<CancelTaskResult>(
  (message) => {
    assertTaskShape(message.result, 'CancelTaskResult');
  },
);

const validateElicitationCompleteNotification =
  createAssertionValidator<ElicitationCompleteNotification>((message) => {
    assertObject(message, 'ElicitationCompleteNotification');
    if (message.method !== 'notifications/elicitation/complete') {
      throw new Error(
        'Validation error for ElicitationCompleteNotification: wrong method',
      );
    }
    assertObject(message.params, 'ElicitationCompleteNotification.params');
    assertString(
      message.params.elicitationId,
      'ElicitationCompleteNotification.params.elicitationId',
    );
  });

const validateTaskStatusNotification =
  createAssertionValidator<TaskStatusNotification>((message) => {
    assertObject(message, 'TaskStatusNotification');
    if (message.method !== 'notifications/tasks/status') {
      throw new Error(
        'Validation error for TaskStatusNotification: wrong method',
      );
    }
    assertTaskShape(message.params, 'TaskStatusNotification.params');
  });

/**
 * replaces the schema validators the 2025-11-25 release needs relaxed or adds
 * @param base validators derived from the published JSON schema
 * @returns validators covering every message of the release
 */
export function extendValidators(base: VersionedValidator): VersionedValidator {
  return {
    requests: {
      ...base.requests,
      'initialize': validateInitializeRequest,
      'tools/call': validateCallToolRequest,
      'sampling/createMessage': validateCreateMessageRequest,
      'elicitation/create': validateElicitRequest,
      'tasks/get': validateGetTaskRequest,
      'tasks/result': validateGetTaskPayloadRequest,
      'tasks/list': validateListTasksRequest,
      'tasks/cancel': validateCancelTaskRequest,
    },
    results: {
      ...base.results,
      'initialize': validateInitializeResult,
      'sampling/createMessage': validateCreateMessageResult,
      'elicitation/create': validateElicitResult,
      'tasks/get': validateGetTaskResult,
      'tasks/result': validateGetTaskPayloadResult,
      'tasks/list': validateListTasksResult,
      'tasks/cancel': validateCancelTaskResult,
    },
    notifications: {
      ...base.notifications,
      'notifications/elicitation/complete':
        validateElicitationCompleteNotification,
      'notifications/tasks/status': validateTaskStatusNotification,
    },
  };
}
