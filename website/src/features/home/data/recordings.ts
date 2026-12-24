import recordings from './recordings.json';

import type { Version } from './versions';

/** what each side saw on the wire during one tool call, in order */
export interface Recording {
  /** messages as the agent sent and received them */
  agent: string[];
  /** the same messages as the server sent and received them */
  server: string[];
}

/** real messages, recorded with official SDK releases on both sides of Core MCP */
export const RECORDINGS: Record<
  Version,
  Record<Version, Recording>
> = recordings;
