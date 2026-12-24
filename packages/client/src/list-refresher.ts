import { jsonifyError } from '@coremcp/core';

import type { Log } from '@coremcp/core';

import type { CacheManager, ListType as CacheListType } from '#cache';
import type { ConnectionManager } from '#connection';

import type { ListType } from '#notification-handler';

/** dependencies for creating a list refresher */
export interface ListRefresherDependencies {
  /** connection manager for server access */
  connectionManager: ConnectionManager;
  /** cache manager instance */
  cacheManager: CacheManager;
  /** optional logger */
  log?: Log;
}

/**
 * creates a function that refreshes list cache from server
 * @param deps dependencies needed for refreshing lists
 * @returns function that refreshes a specific list type for a server
 */
export function createListRefresher(
  deps: ListRefresherDependencies,
): (serverName: string, listType: ListType) => Promise<void> {
  const { connectionManager, cacheManager, log } = deps;

  return async (serverName: string, listType: ListType): Promise<void> => {
    const server = connectionManager.connectors.get(serverName);
    if (!server) {
      return;
    }

    try {
      switch (listType) {
        case 'prompts': {
          const prompts = await server.listPrompts();
          cacheManager.set(
            serverName,
            'prompts' satisfies CacheListType,
            prompts,
          );
          break;
        }
        case 'tools': {
          const tools = await server.listTools();
          cacheManager.set(serverName, 'tools' satisfies CacheListType, tools);
          break;
        }
        case 'resources': {
          const resources = await server.listResources();
          cacheManager.set(
            serverName,
            'resources' satisfies CacheListType,
            resources,
          );
          const templates = await server.listResourceTemplates();
          cacheManager.set(
            serverName,
            'resourceTemplates' satisfies CacheListType,
            templates,
          );
          break;
        }
        default:
          // All list types are handled above, this is exhaustive
          break;
      }
    } catch (error) {
      log?.('error', 'Failed to refresh list cache', {
        serverName,
        listType,
        error: jsonifyError(error),
      });
    }
  };
}
