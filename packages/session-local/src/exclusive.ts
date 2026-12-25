/** last task started for every key */
const lastTasks = new Map<string, Promise<unknown>>();

/**
 * runs a task once all earlier tasks with the same key are over
 *
 * changing a file means reading it first, so two changes at once would lose one of them.
 * @template T result of the task
 * @param key what the task needs for itself, such as the path of a file
 * @param task work to do
 * @returns result of the task
 */
export async function runExclusively<T>(
  key: string,
  task: () => Promise<T>,
): Promise<T> {
  const earlier = lastTasks.get(key);
  const current = (async () => {
    await Promise.allSettled([earlier]);

    return task();
  })();
  lastTasks.set(key, current);

  try {
    return await current;
  } finally {
    if (lastTasks.get(key) === current) {
      lastTasks.delete(key);
    }
  }
}
