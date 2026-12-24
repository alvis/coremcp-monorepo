/**
 * freshness hints on results that clients may cache
 * @see https://modelcontextprotocol.io/specification/2026-07-28/server/utilities/caching
 */

/** how long and by whom a result may be cached _(since 2026-07-28)_ */
export type CacheHint = {
  /** milliseconds the result may be considered fresh, 0 for immediately stale */
  ttlMs: number;
  /** whether the result is the same for every caller or specific to this one */
  cacheScope: 'public' | 'private';
};
