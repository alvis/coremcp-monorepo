/** in-memory store of the tasks started on the test server */

import { JsonRpcError, MCP_ERROR_CODES } from '@coremcp/protocol';

import type { Session } from '@coremcp/core';
import type { JsonifibleObject, JsonifibleValue } from '@coremcp/protocol';

/** default task TTL in milliseconds (60 seconds) */
const DEFAULT_TASK_TTL = 60_000;

/** poll interval suggestion for task status checks */
const DEFAULT_POLL_INTERVAL = 2000;

/** maximum time in milliseconds that tasks/result will block while waiting for a terminal state */
const TASK_RESULT_TIMEOUT = 10_000;

/** internal polling interval in milliseconds used when tasks/result blocks for completion */
const TASK_RESULT_POLL_INTERVAL = 100;

/** statuses a task never leaves */
const TERMINAL_STATUSES: ReadonlySet<TaskStatus> = new Set([
  'completed',
  'failed',
  'cancelled',
]);

/** valid task status values */
type TaskStatus =
  'working' | 'input_required' | 'completed' | 'failed' | 'cancelled';

/** task metadata as sent to the client */
interface TaskDescription {
  /** unique task identifier */
  taskId: string;
  /** current task status */
  status: TaskStatus;
  /** human-readable status description */
  statusMessage: string;
  /** ISO timestamp of task creation */
  createdAt: string;
  /** ISO timestamp of last update */
  lastUpdatedAt: string;
  /** time-to-live in milliseconds */
  ttl: number;
  /** suggested polling interval */
  pollInterval: number | undefined;
}

/** task entry stored in the in-memory task store */
export interface TaskEntry extends TaskDescription {
  /** result payload of a completed task */
  result?: Record<string, JsonifibleValue>;
  /** session that created this task, notified once the task ends */
  session: Session;
  /** channel id at the time the task was created, used to prevent stale notifications */
  originChannelId?: string;
}

/** end state of a task */
interface TaskOutcome {
  /** status the task moves to */
  status: TaskStatus;
  /** human-readable status text */
  statusMessage: string;
  /** result payload of a completed task */
  result?: Record<string, JsonifibleValue>;
}

/** tasks by their identifier, together with the number of the last one */
const store = { tasks: new Map<string, TaskEntry>(), lastId: 0 };

/**
 * creates a new task in the store
 * @param session session that starts the task
 * @param options how the client wants the task to run
 * @param options.task task metadata of the tool call
 * @param options.channelId channel the tool was called on
 * @returns the created task
 */
export function createTask(
  session: Session,
  options: { task: object; channelId?: string },
): TaskEntry {
  const { task, channelId } = options;
  const now = new Date().toISOString();

  store.lastId += 1;

  const entry: TaskEntry = {
    taskId: `task-${store.lastId}`,
    status: 'working',
    statusMessage: 'Task started',
    createdAt: now,
    lastUpdatedAt: now,
    ttl:
      'ttl' in task && typeof task.ttl === 'number'
        ? task.ttl
        : DEFAULT_TASK_TTL,
    pollInterval: DEFAULT_POLL_INTERVAL,
    session,
    originChannelId: channelId,
  };

  store.tasks.set(entry.taskId, entry);

  return entry;
}

/**
 * finds a task by its identifier
 * @param taskId identifier the client was given
 * @returns task as it is now
 * @throws {JsonRpcError} when there is no such task
 */
export function getStoredTask(taskId: string): TaskEntry {
  const entry = store.tasks.get(taskId);

  if (!entry) {
    throw new JsonRpcError({
      code: MCP_ERROR_CODES.INVALID_PARAMS,
      message: `Task not found: ${taskId}`,
    });
  }

  return entry;
}

/**
 * lists the tasks that a session started
 * @param sessionId session to list the tasks of
 * @returns tasks in the order they were created
 */
export function listSessionTasks(sessionId: string): TaskEntry[] {
  return [...store.tasks.values()].filter(
    (entry) => entry.session.id === sessionId,
  );
}

/**
 * checks whether a task has ended
 * @param entry task to check
 * @returns true if the task is completed, failed, or cancelled
 */
export function hasEnded(entry: TaskEntry): boolean {
  return TERMINAL_STATUSES.has(entry.status);
}

/**
 * waits until a task has ended
 * @param taskId task identifier to wait for
 * @returns the ended task
 * @throws {JsonRpcError} when the task is still running after the timeout
 */
export async function waitForEnd(taskId: string): Promise<TaskEntry> {
  const deadline = Date.now() + TASK_RESULT_TIMEOUT;

  do {
    const entry = getStoredTask(taskId);

    if (hasEnded(entry)) {
      return entry;
    }

    await new Promise((resolve) =>
      setTimeout(resolve, TASK_RESULT_POLL_INTERVAL),
    );
  } while (Date.now() < deadline);

  throw new JsonRpcError({
    code: MCP_ERROR_CODES.INTERNAL_ERROR,
    message: `Timed out waiting for task to complete: ${taskId}`,
  });
}

/**
 * ends a task
 * @param entry task to end
 * @param outcome status, explanation and result to leave the task with
 */
export function endTask(entry: TaskEntry, outcome: TaskOutcome): void {
  Object.assign(entry, {
    ...outcome,
    lastUpdatedAt: new Date().toISOString(),
    // there is nothing left to poll for
    pollInterval: undefined,
  });
}

/**
 * picks the part of a task that a client may see
 * @param entry stored task
 * @returns task metadata without the session and the result
 */
export function describeTask(
  entry: TaskEntry,
): JsonifibleObject & TaskDescription {
  const {
    taskId,
    status,
    statusMessage,
    createdAt,
    lastUpdatedAt,
    ttl,
    pollInterval,
  } = entry;

  return {
    taskId,
    status,
    statusMessage,
    createdAt,
    lastUpdatedAt,
    ttl,
    pollInterval,
  };
}
