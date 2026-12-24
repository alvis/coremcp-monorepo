import { describe, expect, it, vi } from 'vitest';

import { completeRequest, MAX_INPUT_ROUNDS } from '#stateless/input';

import type { JsonRpcResultData } from '@coremcp/protocol';

import type { CompleteRequestContext } from '#stateless/input';

const request = {
  method: 'tools/call',
  params: { name: 'book', arguments: { city: 'Oslo' } },
};

const question = {
  method: 'elicitation/create' as const,
  params: {
    message: 'Which day?',
    requestedSchema: { type: 'object' as const, properties: {} },
  },
};

const answer = { action: 'accept', content: { day: 'Monday' } };

/**
 * creates a context whose server gives prepared answers
 * @param results results in the order the server returns them
 * @returns context with spies for both directions
 */
const createContext = (...results: JsonRpcResultData[]) => {
  const exchange = vi.fn<CompleteRequestContext['exchange']>();
  for (const result of results) {
    exchange.mockResolvedValueOnce(result);
  }

  const onRequest = vi
    .fn<CompleteRequestContext['onRequest']>()
    .mockResolvedValue({ result: answer });

  return { exchange, onRequest };
};

describe('fn:completeRequest', () => {
  it('should return a final result right away', async () => {
    const context = createContext({ resultType: 'complete', content: [] });

    const result = await completeRequest(request, context);

    expect(result).toEqual({ resultType: 'complete', content: [] });
    expect(context.exchange).toHaveBeenCalledOnce();
    expect(context.exchange).toHaveBeenCalledWith(request);
    expect(context.onRequest).not.toHaveBeenCalled();
  });

  it('should take a result without a type for a final one', async () => {
    const context = createContext({ content: [] });

    const result = await completeRequest(request, context);

    expect(result).toEqual({ content: [] });
  });

  it('should repeat the request with answers and the state of the server', async () => {
    const context = createContext(
      {
        resultType: 'input_required',
        inputRequests: { day: question },
        requestState: 'step-1',
      },
      { content: [] },
    );

    const result = await completeRequest(request, context);

    expect(result).toEqual({ content: [] });
    expect(context.onRequest).toHaveBeenCalledWith(question);
    expect(context.exchange).toHaveBeenLastCalledWith({
      method: 'tools/call',
      params: {
        ...request.params,
        inputResponses: { day: answer },
        requestState: 'step-1',
      },
    });
  });

  it('should leave the state of an earlier round out when the server drops it', async () => {
    const context = createContext(
      { resultType: 'input_required', requestState: 'step-1' },
      { resultType: 'input_required', inputRequests: { day: question } },
      { content: [] },
    );

    await completeRequest(request, context);

    expect(context.exchange).toHaveBeenNthCalledWith(2, {
      method: 'tools/call',
      params: { ...request.params, requestState: 'step-1' },
    });
    expect(context.exchange).toHaveBeenNthCalledWith(3, {
      method: 'tools/call',
      params: { ...request.params, inputResponses: { day: answer } },
    });
  });

  it('should fail when the client can not provide the input', async () => {
    const context = createContext({
      resultType: 'input_required',
      inputRequests: { day: question },
    });
    context.onRequest.mockResolvedValue({
      error: { code: -32_603, message: 'nobody to ask' },
    });

    await expect(completeRequest(request, context)).rejects.toThrow(
      'nobody to ask',
    );
    expect(context.exchange).toHaveBeenCalledOnce();
  });

  it('should fail when the server does not say what it needs', async () => {
    const context = createContext({ resultType: 'input_required' });

    await expect(completeRequest(request, context)).rejects.toThrow(
      'without saying which',
    );
  });

  it('should give up on a server that never stops asking', async () => {
    const context = createContext();
    context.exchange.mockResolvedValue({
      resultType: 'input_required',
      requestState: 'again',
    });

    await expect(completeRequest(request, context)).rejects.toThrow(
      `after ${MAX_INPUT_ROUNDS} answers`,
    );
    expect(context.exchange).toHaveBeenCalledTimes(MAX_INPUT_ROUNDS + 1);
  });

  it('should refuse a result of an unknown type', async () => {
    const context = createContext({ resultType: 'postponed' });

    await expect(completeRequest(request, context)).rejects.toThrow(
      'unexpected result type "postponed"',
    );
  });

  it('should refuse questions in reply to a request that has none', async () => {
    const context = createContext({
      resultType: 'input_required',
      inputRequests: { day: question },
    });

    await expect(
      completeRequest({ method: 'tools/list' }, context),
    ).rejects.toThrow('unexpected result type "input_required"');
    expect(context.onRequest).not.toHaveBeenCalled();
  });
});
