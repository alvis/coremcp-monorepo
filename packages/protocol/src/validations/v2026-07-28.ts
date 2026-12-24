import { createMessageValidator } from './schema';

import type { Ajv } from 'ajv';

import type { InputRequiredResult } from '#input-required';
import type { JsonRpcMessage } from '#jsonrpc';

import type { MessageValidator, VersionedValidator } from './types';

const VERSION = '2026-07-28';

/**
 * accepts unfinished results from the methods that may ask for more input
 * @param validators validators created from the version's schema
 * @param ajv AJV instance with loaded schema
 * @returns validators that check each result against the shape its resultType announces
 */
export function acceptInputRequired(
  validators: VersionedValidator,
  ajv: Ajv,
): VersionedValidator {
  const validateInputRequired = createMessageValidator<InputRequiredResult>(
    ajv,
    VERSION,
    'InputRequiredResult',
  );

  const either =
    <M>(
      validateComplete: MessageValidator<M>,
    ): MessageValidator<M | InputRequiredResult> =>
    (message: JsonRpcMessage) =>
      message.result?.resultType === 'input_required'
        ? validateInputRequired(message)
        : validateComplete(message);

  return {
    ...validators,
    results: {
      ...validators.results,
      'tools/call': either(validators.results['tools/call']),
      'prompts/get': either(validators.results['prompts/get']),
      'resources/read': either(validators.results['resources/read']),
    },
  };
}
