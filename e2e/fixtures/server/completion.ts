/** argument completion of the test server */

import type { Complete } from '@coremcp/server';

/** values offered for each argument, by the type and the name or URI of its reference */
const SUGGESTIONS: ReadonlyMap<string, readonly string[]> = new Map([
  [
    'ref/prompt greeting-prompt name',
    ['Alice', 'Bob', 'Charlie', 'David', 'Eve'],
  ],
  ['ref/prompt styled-prompt style', ['formal', 'casual', 'friendly']],
  ['ref/prompt styled-prompt format', ['short', 'long']],
  [
    'ref/prompt complex_prompt temperature',
    ['high', 'hot', 'humid', 'low', 'mild', 'warm'],
  ],
  ['ref/resource test://text/{id} id', ['1', '2', '3']],
  ['ref/resource test://binary/{id} id', ['1', '2']],
]);

/**
 * handles argument completion requests for prompts and resource templates
 * @param params request parameters for completion
 * @param params.ref reference to prompt or resource template
 * @param params.argument argument information for completion
 * @returns completion results with suggested values
 */
export const complete: Complete = async ({ ref, argument }) => {
  const target = ref.type === 'ref/prompt' ? ref.name : ref.uri;
  const prefix = argument.value.toLowerCase();
  const key = `${ref.type} ${target} ${argument.name}`;
  const values = (SUGGESTIONS.get(key) ?? []).filter((value) =>
    value.toLowerCase().startsWith(prefix),
  );

  return { completion: { values, total: values.length, hasMore: false } };
};
