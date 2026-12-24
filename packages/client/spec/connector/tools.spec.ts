import { describe, expect, it, vi } from 'vitest';

import { callTool, ToolError } from '#connector/tools';

describe('fn:callTool', () => {
  it.each([
    [
      'the text of the result',
      { isError: true, content: [{ type: 'text', text: 'broken' }] },
      'broken',
    ],
    ['the tool, if there is no text', { isError: true }, 'Tool call failed: t'],
  ])('should fail with %s', async (_, result, message) => {
    const sendRequest = vi.fn().mockResolvedValue(result);

    await expect(callTool(sendRequest, { name: 't' })).rejects.toThrow(
      new ToolError(message, result as never),
    );
  });
});
