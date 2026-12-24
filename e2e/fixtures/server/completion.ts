/** argument completion of the test server */

import type { Complete } from '@coremcp/server';

/** values offered for each argument, by the name of its prompt or the URI of its template */
const SUGGESTIONS: Readonly<Record<string, Record<string, string[]>>> = {
  'greeting-prompt': { name: ['Alice', 'Bob', 'Charlie', 'David', 'Eve'] },
  'styled-prompt': {
    style: ['formal', 'casual', 'friendly'],
    format: ['short', 'long'],
  },
  'complex_prompt': {
    temperature: ['high', 'hot', 'humid', 'low', 'mild', 'warm'],
  },
  'test://text/{id}': { id: ['1', '2', '3'] },
  'test://binary/{id}': { id: ['1', '2'] },
};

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
  const values = (SUGGESTIONS[target]?.[argument.name] ?? []).filter((value) =>
    value.toLowerCase().startsWith(prefix),
  );

  return { completion: { values, total: values.length, hasMore: false } };
};
