/** tools that compute their result without involving the client */

import {
  extractNumber,
  extractProgressToken,
  extractString,
  isEnabled,
} from '../arguments';
import { RED_PIXEL_PNG_BASE64 } from '../constants';

import { createTextResult } from './result';

import type { CallToolResult, JsonifibleValue } from '@coremcp/protocol';
import type { CallTool, RequestContext } from '@coremcp/server';

/** milliseconds per second for timeout calculations */
const MILLISECONDS_PER_SECOND = 1000;

/** number of progress steps emitted during slow-operation when a progress token is present */
const PROGRESS_TOTAL_STEPS = 5;

/** number of items in the structured output unless the client asks for another */
const DEFAULT_ITEM_COUNT = 3;

/** implementations by tool name */
export const basicTools: Record<string, CallTool> = {
  'echo': async ({ arguments: args }) =>
    createTextResult(extractString(args, 'text', '')),
  'add': async ({ arguments: args }) =>
    createTextResult(
      String(extractNumber(args, 'a', 0) + extractNumber(args, 'b', 0)),
    ),
  'get-image': async () => ({
    content: [
      { type: 'image', data: RED_PIXEL_PNG_BASE64, mimeType: 'image/png' },
    ],
  }),
  'slow-operation': runSlowOperation,
  'structured-output': async ({ arguments: args }) => {
    const itemCount = extractNumber(args, 'itemCount', DEFAULT_ITEM_COUNT);
    const structured: Record<string, JsonifibleValue> = {
      itemsProcessed: itemCount,
      status: 'complete',
      results: Array.from({ length: itemCount }, (_, i) => `item-${i + 1}`),
    };

    return {
      ...createTextResult(JSON.stringify(structured)),
      structuredContent: structured,
    };
  },
  'trigger-internal-error': async () => {
    throw new Error('Unexpected internal error');
  },
};

/**
 * waits for the requested duration, reporting progress if the client wants it
 * @param params request parameters
 * @param context request context
 * @returns tool result sent once the time is over
 */
async function runSlowOperation(
  params: Parameters<CallTool>[0],
  context: RequestContext,
): Promise<CallToolResult> {
  const { session, abort } = context;
  const duration = extractNumber(params.arguments, 'duration', 1);
  const durationMs = duration * MILLISECONDS_PER_SECOND;
  const progressToken = extractProgressToken(params);

  if (progressToken === undefined) {
    await sleep(durationMs, abort);
  } else {
    const isTotalKnown = !isEnabled(params.arguments, 'noTotal');

    for (let step = 1; step <= PROGRESS_TOTAL_STEPS; step++) {
      await sleep(durationMs / PROGRESS_TOTAL_STEPS, abort);
      await session.notify({
        method: 'notifications/progress',
        params: {
          progressToken,
          progress: step,
          ...(isTotalKnown && { total: PROGRESS_TOTAL_STEPS }),
        },
      });
    }
  }

  return createTextResult(`Operation completed after ${duration} second(s)`);
}

/**
 * waits for a while, giving up as soon as the request is cancelled
 * @param milliseconds time to wait
 * @param abort signal that fires when the client cancels the request
 * @returns promise that resolves once the time is over
 */
async function sleep(milliseconds: number, abort: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const cancel = (): void => {
      clearTimeout(timer);
      reject(new Error('Operation cancelled'));
    };

    const timer = setTimeout(() => {
      abort.removeEventListener('abort', cancel);
      resolve();
    }, milliseconds);

    if (abort.aborted) {
      cancel();
    } else {
      abort.addEventListener('abort', cancel, { once: true });
    }
  });
}
