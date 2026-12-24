/** every published version of the protocol, oldest first */
export const VERSIONS = [
  '2024-11-05',
  '2025-03-26',
  '2025-06-18',
  '2025-11-25',
  '2026-07-28',
] as const;

/** a published version of the protocol */
export type Version = (typeof VERSIONS)[number];
