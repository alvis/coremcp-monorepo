import { JsonRpcError } from '@coremcp/protocol';
import { describe, expect, it } from 'vitest';

import { createStatelessError } from '#stateless/error';

describe('fn:createStatelessError', () => {
  it.each([
    ['resource not found', -32_001, -32_602],
    ['resource not found until 2025-11-25', -32_002, -32_602],
    ['url elicitation required', -32_042, -32_600],
  ])('should replace the retired code for %s', (_, code, expected) => {
    const error = new JsonRpcError({
      code,
      message: 'message',
      data: { uri: 'test://1' },
    });

    expect(createStatelessError(7, error)).toEqual({
      jsonrpc: '2.0',
      id: 7,
      error: { code: expected, message: 'message', data: { uri: 'test://1' } },
    });
  });

  it('should keep other codes', () => {
    const error = new JsonRpcError({ code: -32_601, message: 'message' });

    expect(createStatelessError('a', error)).toMatchObject({
      id: 'a',
      error: { code: -32_601 },
    });
  });

  it('should not disclose what an unexpected error says', () => {
    expect(createStatelessError(1, new Error('secret'))).toMatchObject({
      error: { code: -32_603, message: 'Internal Error' },
    });
  });
});
