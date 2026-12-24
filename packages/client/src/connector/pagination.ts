import type { Cursor, JsonRpcRequestEnvelope } from '@coremcp/protocol';

/** callback that sends a request and returns the response */
type SendRequest = <T>(
  request: Pick<JsonRpcRequestEnvelope, 'method' | 'params'>,
) => Promise<T>;

/**
 * recursively fetches all paginated results using nextCursor
 * @param sendRequest function to send a request to the server
 * @param method the method to call for fetching results
 * @param extractItems function to extract items from the result
 * @returns promise resolving to all items across all pages
 */
export async function fetchAllPaginated<
  TResult extends { nextCursor?: Cursor },
  TItem,
>(
  sendRequest: SendRequest,
  method: `${string}/list`,
  extractItems: (result: TResult) => TItem[],
): Promise<TItem[]> {
  const allItems: TItem[] = [];
  let cursor: Cursor | undefined;

  do {
    const request = {
      method,
      params: { cursor },
    };

    const result = await sendRequest<TResult>(request);
    const items = extractItems(result);
    allItems.push(...items);
    cursor = result.nextCursor;
  } while (cursor);

  return allItems;
}
