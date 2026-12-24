/**
 * requests a server answers only after asking the client for more input
 * @module
 * @see https://modelcontextprotocol.io/specification/2026-07-28/basic/patterns/mrtr
 */

import { JsonRpcError } from '@coremcp/protocol';

import type {
  InputRequiredResult,
  InputResponseParams,
  InputResponses,
  JsonRpcRequestEnvelope,
  JsonRpcResultData,
} from '@coremcp/protocol';

import type { OnRequest } from '#types';

/** how often a server may ask for input before the client gives up */
export const MAX_INPUT_ROUNDS = 10;

/** requests a server may answer by asking for input */
const INPUT_METHODS: ReadonlySet<string> = new Set([
  'prompts/get',
  'resources/read',
  'tools/call',
]);

/** request as a caller states it, before an id and metadata are added */
export type OutgoingRequest = Pick<JsonRpcRequestEnvelope, 'method'> &
  Partial<Pick<JsonRpcRequestEnvelope, 'params'>>;

/** what completing a request depends on */
export interface CompleteRequestContext {
  /** sends one request and waits for its result */
  exchange: (request: OutgoingRequest) => Promise<JsonRpcResultData>;
  /** answers a request made by the server */
  onRequest: OnRequest;
}

/**
 * sends a request and repeats it with the input the server asks for
 * @param request request to complete
 * @param context how to reach the server and answer its questions
 * @returns final result, once the server needs nothing more
 * @throws {Error} when the server never settles or answers with an unknown kind of result
 */
export async function completeRequest(
  request: OutgoingRequest,
  context: CompleteRequestContext,
): Promise<JsonRpcResultData> {
  const { method, params } = request;
  let answers: InputResponseParams = {};

  for (let round = 0; round <= MAX_INPUT_ROUNDS; round++) {
    const result = await context.exchange({
      method,
      params: { ...params, ...answers },
    });

    if (!isInputRequired(method, result)) {
      return result;
    }

    answers = await answerInput(result, context.onRequest);
  }

  throw new Error(
    `Server asked for more input after ${MAX_INPUT_ROUNDS} answers to ${method}`,
  );
}

/**
 * tells a question from a final result
 * @param method method the result answers
 * @param result result received from the server
 * @returns true when the server needs more input
 * @throws {Error} when the result is of a kind the method can't have
 */
function isInputRequired(
  method: string,
  result: JsonRpcResultData,
): result is InputRequiredResult {
  const { resultType = 'complete' } = result;

  if (resultType === 'input_required' && INPUT_METHODS.has(method)) {
    return true;
  }

  if (resultType !== 'complete') {
    throw new Error(
      `Server answered ${method} with unexpected result type ${JSON.stringify(resultType)}`,
    );
  }

  return false;
}

/**
 * collects what the server asked for
 * @param result unfinished result naming the input needed
 * @param onRequest answers a request made by the server
 * @returns parameters to repeat the request with
 * @throws {Error} when the server asks for nothing or an input can't be provided
 */
async function answerInput(
  result: InputRequiredResult,
  onRequest: OnRequest,
): Promise<InputResponseParams> {
  const { inputRequests, requestState } = result;

  if (!inputRequests && requestState === undefined) {
    throw new Error('Server asked for input without saying which');
  }

  const inputResponses: InputResponses = {};

  // one at a time, since each question may put a dialog in front of a person
  for (const [key, question] of Object.entries(inputRequests ?? {})) {
    const answer = await onRequest(question);

    if ('error' in answer) {
      throw new JsonRpcError(answer.error);
    }

    inputResponses[key] = answer.result as InputResponses[string];
  }

  return {
    ...(inputRequests && { inputResponses }),
    ...(requestState !== undefined && { requestState }),
  };
}
