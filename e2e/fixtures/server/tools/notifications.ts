/** tools that make the server send a notification to its client */

import { extractString } from '../arguments';

import { createTextResult } from './result';

import type { JsonifibleValue, McpLogLevel } from '@coremcp/protocol';
import type { CallTool } from '@coremcp/server';

/** implementations by tool name */
export const notificationTools: Record<string, CallTool> = {
  'trigger-list-changed': async ({ arguments: args }, { session }) => {
    const target = extractString(args, 'target', 'tools');
    const method = `notifications/${target}/list_changed` as const;

    await session.notify({ method });

    return createTextResult(`Sent ${method} notification`);
  },
  'trigger-resource-updated': async ({ arguments: args }, { session }) => {
    const uri = extractString(args, 'uri', 'test://text/1');

    await session.notify({
      method: 'notifications/resources/updated',
      params: { uri },
    });

    return createTextResult(`Sent notifications/resources/updated for ${uri}`);
  },
  'trigger-log': async ({ arguments: args }, { session }) => {
    const level = extractString(args, 'level', 'info') as McpLogLevel;
    const data = (
      args?.data === undefined ? 'test log' : args.data
    ) as JsonifibleValue;
    const logger = extractString(args, 'logger', '');

    await session.sendLog(level, data, logger || undefined);

    return createTextResult(`Log notification sent at level: ${level}`);
  },
};
