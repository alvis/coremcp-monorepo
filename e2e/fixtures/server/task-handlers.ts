/** task handlers of the test server */

import { JsonRpcError, MCP_ERROR_CODES } from '@coremcp/protocol';

import {
  describeTask,
  endTask,
  getStoredTask,
  hasEnded,
  listSessionTasks,
  waitForEnd,
} from './task-store';

import type { JsonifibleObject } from '@coremcp/protocol';
import type {
  CancelTask,
  GetTask,
  GetTaskResultPayload,
  ListTasks,
} from '@coremcp/server';

/**
 * handles task status retrieval requests
 * @param params request parameters
 * @param params.taskId the task ID to look up
 * @returns task status information
 */
export const getTask: GetTask = async ({ taskId }) =>
  describeTask(getStoredTask(taskId));

/**
 * handles task result retrieval requests, waiting for the task to end
 * @param params request parameters
 * @param params.taskId the task ID whose result to retrieve
 * @returns the task result payload
 * @throws {JsonRpcError} when the task has failed or been cancelled
 */
export const getTaskResult: GetTaskResultPayload = async ({ taskId }) => {
  const { status, statusMessage, result } = await waitForEnd(taskId);

  if (status === 'failed') {
    throw new JsonRpcError({
      code: MCP_ERROR_CODES.INTERNAL_ERROR,
      message: `Task failed: ${statusMessage}`,
    });
  }

  if (status === 'cancelled') {
    throw new JsonRpcError({
      code: MCP_ERROR_CODES.INTERNAL_ERROR,
      message: 'Task was cancelled',
    });
  }

  return {
    ...result,
    _meta: {
      ...(result?._meta as JsonifibleObject | undefined),
      'io.modelcontextprotocol/related-task': { taskId },
    },
  };
};

/**
 * handles task listing requests
 * @param _params request parameters, unused as all tasks fit on one page
 * @param context request context
 * @param context.session session to list the tasks of
 * @returns list of all tasks visible to the requesting session
 */
export const listTasks: ListTasks = async (_params, { session }) => ({
  tasks: listSessionTasks(session.id).map((entry) => describeTask(entry)),
});

/**
 * handles task cancellation requests
 * @param params request parameters
 * @param params.taskId the task ID to cancel
 * @returns updated task status
 * @throws {JsonRpcError} when the task has already ended
 */
export const cancelTask: CancelTask = async ({ taskId }) => {
  const entry = getStoredTask(taskId);

  if (hasEnded(entry)) {
    throw new JsonRpcError({
      code: MCP_ERROR_CODES.INVALID_PARAMS,
      message: 'Cannot cancel task in terminal state',
    });
  }

  endTask(entry, {
    status: 'cancelled',
    statusMessage: 'Task cancelled by client',
  });

  return describeTask(entry);
};
