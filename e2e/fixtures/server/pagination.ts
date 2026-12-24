/** list handlers of the test server, which hand out their items in pages */

import { TEST_PROMPTS } from './constants';

import type { ListPrompts, ListResources, ListTools } from '@coremcp/server';

/** maximum number of tools or resources returned per page */
const PAGE_SIZE = 3;

/** page size for prompt listing, sized to fit all test prompts on a single page */
const PROMPT_PAGE_SIZE = TEST_PROMPTS.length;

/**
 * handles tool listing requests
 * @param params request parameters including optional cursor
 * @param context request context
 * @param context.session session that knows the tools
 * @returns page of tools with the cursor of the next one
 */
export const listTools: ListTools = async (params, { session }) => {
  const { page, ...rest } = paginate(session.tools, PAGE_SIZE, params?.cursor);

  return { tools: page, ...rest };
};

/**
 * handles resource listing requests
 * @param params request parameters including optional cursor
 * @param context request context
 * @param context.session session that knows the resources
 * @returns page of resources with the cursor of the next one
 */
export const listResources: ListResources = async (params, { session }) => {
  const { page, ...rest } = paginate(
    session.resources,
    PAGE_SIZE,
    params?.cursor,
  );

  return { resources: page, ...rest };
};

/**
 * handles prompt listing requests
 * @param params request parameters including optional cursor
 * @param context request context
 * @param context.session session that knows the prompts
 * @returns page of prompts with the cursor of the next one
 */
export const listPrompts: ListPrompts = async (params, { session }) => {
  const { page, ...rest } = paginate(
    session.prompts,
    PROMPT_PAGE_SIZE,
    params?.cursor,
  );

  return { prompts: page, ...rest };
};

/**
 * cuts one page out of a list
 * @param items complete list
 * @param size number of items per page
 * @param cursor cursor of the page, or undefined for the first one
 * @returns items of the page, and the cursor of the next page if there is one
 */
function paginate<T>(
  items: readonly T[],
  size: number,
  cursor?: string,
): { page: T[]; nextCursor?: string } {
  const start = decodeCursor(cursor);
  const end = start + size;

  return {
    page: items.slice(start, end),
    ...(end < items.length && { nextCursor: btoa(String(end)) }),
  };
}

/**
 * decodes an opaque base64 cursor to a numeric start index
 * @param cursor base64-encoded cursor string or undefined
 * @returns the decoded start index, or 0 if no cursor provided
 */
function decodeCursor(cursor: string | undefined): number {
  const decoded = cursor ? Number(atob(cursor)) : 0;

  return Number.isFinite(decoded) && decoded >= 0 ? decoded : 0;
}
