import { jsonifyError, mapMcpLogLevel } from '@coremcp/core';

import type { Log } from '@coremcp/core';
import type {
  McpServerNotification,
  ProgressToken,
  RequestId,
  Task,
} from '@coremcp/protocol';

import type { CacheManager } from '#cache';
import type { McpConnector } from '#connector';
import type {
  OnCancelled,
  OnElicitationComplete,
  OnListChange,
  OnLogMessage,
  OnProgress,
  OnResourceChange,
  OnTaskStatus,
} from '#types';

/** type of list that can be changed */
export type ListType = 'prompts' | 'tools' | 'resources';

/** dependencies needed for server notification handler */
export interface ServerNotificationHandlerDependencies {
  /** callback for list change notifications */
  onListChange?: OnListChange;
  /** callback for resource updated notifications */
  onResourceChange?: OnResourceChange;
  /** callback for progress notifications */
  onProgress?: OnProgress;
  /** callback for cancelled notifications */
  onCancelled?: OnCancelled;
  /** callback for out-of-band elicitation completion notifications */
  onElicitationComplete?: OnElicitationComplete;
  /** callback for log message notifications */
  onLogMessage?: OnLogMessage;
  /** callback for task status notifications */
  onTaskStatus?: OnTaskStatus;
  /** optional logger for debugging */
  log?: Log;
  /** optional cache manager for auto-refresh on list changes */
  cacheManager?: CacheManager;
  /** function to refresh list from server */
  refreshList?: (serverName: string, listType: ListType) => Promise<void>;
}

/** context for notification handlers */
interface NotificationContext extends ServerNotificationHandlerDependencies {
  /** the connector that received the notification */
  connector: McpConnector;
}

/**
 * creates a handler for server notifications
 * @param params dependencies required for handling notifications
 * @returns handler function for processing server notifications
 */
export function createServerNotificationHandler(
  params: ServerNotificationHandlerDependencies,
): (
  connector: McpConnector,
  notification: McpServerNotification,
) => Promise<void> {
  return async (connector, notification) => {
    const context: NotificationContext = { connector, ...params };

    try {
      await dispatchNotification(context, notification);
    } catch (error) {
      params.log?.('error', 'Failed to handle server notification', {
        method: notification.method,
        error: jsonifyError(error),
      });
    }
  };
}

/**
 * dispatches notification to appropriate handler based on method
 * @param context notification handler context
 * @param notification server notification to dispatch
 * @returns promise that resolves when notification is handled
 */
async function dispatchNotification(
  context: NotificationContext,
  notification: McpServerNotification,
): Promise<void> {
  switch (notification.method) {
    case 'notifications/message':
      return handleLogMessage(context, notification.params);
    case 'notifications/resources/updated':
      return handleResourceUpdated(context, notification.params);
    case 'notifications/tools/list_changed':
      return handleListChanged(context, 'tools');
    case 'notifications/resources/list_changed':
      return handleListChanged(context, 'resources');
    case 'notifications/prompts/list_changed':
      return handleListChanged(context, 'prompts');
    case 'notifications/progress':
      return handleProgress(context, notification.params);
    case 'notifications/cancelled':
      return handleCancelled(context, notification.params);
    case 'notifications/elicitation/complete':
      return handleElicitationComplete(context, notification.params);
    case 'notifications/tasks/status':
      return handleTaskStatus(context, notification.params);
    default:
      context.log?.('warn', 'Unknown notification from server', {
        method: (notification as { method: string }).method,
      });
  }
}

/**
 * handles log message notifications from server
 * @param context notification handler context
 * @param params log message parameters
 * @param params.level severity level of the log
 * @param params.data log message content
 * @param params.logger optional logger name
 */
async function handleLogMessage(
  context: NotificationContext,
  params: {
    level: Parameters<typeof mapMcpLogLevel>[0];
    data: unknown;
    logger?: string;
  },
): Promise<void> {
  context.log?.(mapMcpLogLevel(params.level), params.data as string, {
    logger: params.logger,
  });

  await context.onLogMessage?.({
    connector: context.connector,
    level: params.level,
    data: params.data,
    logger: params.logger,
  });
}

/**
 * handles resource updated notifications
 * @param context notification handler context
 * @param params resource update parameters
 * @param params.uri identifies which resource changed
 */
async function handleResourceUpdated(
  context: NotificationContext,
  params: { uri: string },
): Promise<void> {
  context.log?.('debug', 'Resource updated', { uri: params.uri });

  await context.onResourceChange?.({
    connector: context.connector,
    uri: params.uri,
  });
}

/**
 * handles list changed notifications for tools, resources, or prompts
 * @param context notification handler context
 * @param changeType type of list that changed
 */
async function handleListChanged(
  context: NotificationContext,
  changeType: ListType,
): Promise<void> {
  context.log?.('debug', `${capitalize(changeType)} list changed`);

  if (context.cacheManager && context.refreshList) {
    const serverName = context.connector.info.name;
    context.cacheManager.invalidate(serverName, changeType);

    const capabilities = context.connector.info.capabilities;
    const supportsListChanged = capabilities?.[changeType]?.listChanged;

    if (supportsListChanged) {
      await context.refreshList(serverName, changeType);
    }
  }

  await context.onListChange?.({
    connector: context.connector,
    changeType,
  });
}

/**
 * handles progress notifications
 * @param context notification handler context
 * @param params progress notification parameters
 * @param params.progressToken token identifying the request
 * @param params.progress current progress value
 * @param params.total optional total progress value
 * @param params.message optional progress message
 */
async function handleProgress(
  context: NotificationContext,
  params: {
    progressToken: ProgressToken;
    progress: number;
    total?: number;
    message?: string;
  },
): Promise<void> {
  context.log?.('debug', 'Progress update', params);

  await context.onProgress?.({
    connector: context.connector,
    progressToken: params.progressToken,
    progress: params.progress,
    total: params.total,
    message: params.message,
  });
}

/**
 * handles cancelled notifications
 * @param context notification handler context
 * @param params cancellation parameters
 * @param params.requestId identifies which request the server gave up on
 * @param params.reason optional cancellation reason
 */
async function handleCancelled(
  context: NotificationContext,
  params: { requestId: RequestId; reason?: string },
): Promise<void> {
  context.log?.('debug', 'Request cancelled', params);

  await context.onCancelled?.({
    connector: context.connector,
    requestId: params.requestId,
    reason: params.reason,
  });
}

/**
 * handles out-of-band elicitation completion notifications
 * @param context notification handler context
 * @param params completion parameters
 * @param params.elicitationId opaque identifier for the completed elicitation
 */
async function handleElicitationComplete(
  context: NotificationContext,
  params: { elicitationId: string },
): Promise<void> {
  context.log?.('debug', 'Elicitation completed', params);

  await context.onElicitationComplete?.({
    connector: context.connector,
    elicitationId: params.elicitationId,
  });
}

/**
 * handles task status notifications
 * @param context notification handler context
 * @param task latest task state sent by the server
 */
async function handleTaskStatus(
  context: NotificationContext,
  task: Task,
): Promise<void> {
  context.log?.('debug', 'Task status updated', task);

  await context.onTaskStatus?.({
    connector: context.connector,
    task,
  });
}

/**
 * capitalizes the first letter of a string
 * @param str string to capitalize
 * @returns string with first letter capitalized
 */
function capitalize(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1);
}
