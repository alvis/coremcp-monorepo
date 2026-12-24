import type { CallToolResult } from '@coremcp/protocol';

/**
 * creates a tool result made of one text
 * @param text text to return
 * @returns finished tool result
 */
export function createTextResult(text: string): CallToolResult {
  return { content: [{ type: 'text', text }] };
}
