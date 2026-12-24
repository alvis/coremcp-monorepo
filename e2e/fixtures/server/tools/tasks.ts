/** tools that run as a task when the client asks for it */

import { setTimeout as delay } from 'node:timers/promises';

import { extractString, isEnabled } from '../arguments';
import { sendServerRequest } from '../server-request';
import { createTask, describeTask, endTask } from '../task-store';

import { createTextResult } from './result';

import type { Session } from '@coremcp/core';
import type { CallToolResult } from '@coremcp/protocol';
import type { CallTool } from '@coremcp/server';

import type { TaskEntry } from '../task-store';

/** simulated async task processing delay in milliseconds */
const TASK_PROCESSING_DELAY = 500;

/** implementations by tool name */
export const taskTools: Record<string, CallTool> = {
  'task-operation': async (params, { session, channelId }) => {
    const { arguments: args, task } = params;
    const input = extractString(args, 'input', 'default');

    if (!task) {
      return createTextResult(`Synchronously processed input: ${input}`);
    }

    const entry = createTask(session, { task, channelId });

    void processTask(entry, {
      input,
      needsSampling: isEnabled(args, 'triggerSampling'),
      needsElicitation: isEnabled(args, 'triggerElicitation'),
    });

    return createTaskResult(entry);
  },
  'task-failing': async (params, { session, channelId }) => {
    const { arguments: args, task } = params;
    const reason = extractString(args, 'reason', 'Simulated failure');

    if (!task) {
      return { ...createTextResult(reason), isError: true };
    }

    const entry = createTask(session, { task, channelId });

    void failTask(entry, reason);

    return createTaskResult(entry);
  },
};

/**
 * creates the result of a tool call that goes on as a task
 * @param entry task started by the call
 * @returns tool result pointing to the task
 */
function createTaskResult(entry: TaskEntry): CallToolResult {
  return { content: [], task: describeTask(entry) };
}

/**
 * simulates the work of a task, involving the client where asked to
 * @param entry task to work on
 * @param work what the task has to do
 * @param work.input text that ends up in the result
 * @param work.needsSampling whether to send a sampling request along the way
 * @param work.needsElicitation whether to send an elicitation request along the way
 */
async function processTask(
  entry: TaskEntry,
  work: { input: string; needsSampling: boolean; needsElicitation: boolean },
): Promise<void> {
  const { session, taskId } = entry;

  await delay(TASK_PROCESSING_DELAY);

  if (work.needsSampling) {
    await requestSampling(session, taskId);
  }

  if (work.needsElicitation) {
    await requestElicitation(session, taskId);
  }

  endTask(entry, {
    status: 'completed',
    statusMessage: 'Task completed successfully',
    result: {
      content: [{ type: 'text', text: `Task processed input: ${work.input}` }],
    },
  });
  await notifyTaskStatus(entry);
}

/**
 * simulates a task that fails while it runs
 * @param entry task to fail
 * @param reason explanation passed on to the client
 */
async function failTask(entry: TaskEntry, reason: string): Promise<void> {
  await delay(TASK_PROCESSING_DELAY);

  endTask(entry, { status: 'failed', statusMessage: reason });
  await notifyTaskStatus(entry);
}

/**
 * asks the client for a sampled message on behalf of a task
 * @param session session the task belongs to
 * @param taskId task in need of the message
 */
async function requestSampling(
  session: Session,
  taskId: string,
): Promise<void> {
  await sendServerRequest(session, 'sampling/createMessage', {
    messages: [
      {
        role: 'user',
        content: { type: 'text', text: `Task ${taskId} needs sampling` },
      },
    ],
    maxTokens: 100,
    _meta: { 'io.modelcontextprotocol/related-task': { taskId } },
  });
}

/**
 * asks the user for input on behalf of a task
 * @param session session the task belongs to
 * @param taskId task in need of the input
 */
async function requestElicitation(
  session: Session,
  taskId: string,
): Promise<void> {
  await sendServerRequest(session, 'elicitation/create', {
    message: `Task ${taskId} needs user input`,
    requestedSchema: {
      type: 'object',
      properties: {
        value: {
          type: 'string',
          title: 'Value',
          description: 'A value to provide for the task',
        },
      },
      required: ['value'],
    },
    _meta: { 'io.modelcontextprotocol/related-task': { taskId } },
  });
}

/**
 * tells the client that started a task about its current status
 * @param entry task whose status changed
 */
async function notifyTaskStatus(entry: TaskEntry): Promise<void> {
  try {
    await entry.session.notify(
      { method: 'notifications/tasks/status', params: describeTask(entry) },
      { channelId: entry.originChannelId },
    );
  } catch {
    // best-effort notification delivery; ignore errors from closed sessions
  }
}
