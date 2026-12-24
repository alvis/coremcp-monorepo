/**
 * waits until everything has settled, but no longer than given
 * @param promises work to wait for, whether it succeeds or not
 * @param timeout longest time to wait in milliseconds
 */
export async function settleWithin(
  promises: Array<Promise<unknown>>,
  timeout: number,
): Promise<void> {
  const { promise: timedOut, resolve } = Promise.withResolvers<void>();
  const timer = setTimeout(resolve, timeout);

  await Promise.race([Promise.allSettled(promises), timedOut]);
  clearTimeout(timer);
}
