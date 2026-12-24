/**
 * lookup of a tool in a list served in pages
 * @module
 */

import type { ListToolsResult, Tool } from '@coremcp/protocol';

/**
 * finds a tool by reading the list until it shows up
 * @param name what a client calls the tool by
 * @param listTools reads one page of the list
 * @returns definition of the tool, undefined when the list has no such tool
 */
export async function lookupTool(
  name: string | undefined,
  listTools: (cursor: string | undefined) => Promise<ListToolsResult>,
): Promise<Tool | undefined> {
  let cursor: string | undefined;

  do {
    const { tools, nextCursor } = await listTools(cursor);
    const tool = tools.find((candidate) => candidate.name === name);

    if (tool) {
      return tool;
    }

    // a server repeating its cursor would keep this going forever
    cursor = nextCursor === cursor ? undefined : nextCursor;
  } while (cursor !== undefined);

  return undefined;
}
