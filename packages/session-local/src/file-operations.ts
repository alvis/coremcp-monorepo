import { randomUUID } from 'node:crypto';
import {
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';

import type { RecordedSessionData } from '@coremcp/core';

const SESSION_FILE_EXTENSION = '.json';

/** errors of a file that does not exist, or never could */
const MISSING_FILE_ERRORS = new Set(['ENOENT', 'ENAMETOOLONG']);

/**
 * gets the file path for a session
 *
 * the identifier comes from the client, so it must not lead out of the directory.
 * @param storeDirectory base directory for session files
 * @param sessionId unique identifier of the session
 * @returns absolute file path
 */
export function getSessionFilePath(
  storeDirectory: string,
  sessionId: string,
): string {
  return join(
    storeDirectory,
    `${encodeURIComponent(sessionId)}${SESSION_FILE_EXTENSION}`,
  );
}

/**
 * extracts the session identifier from a filename
 * @param filename name of a file in the store directory
 * @returns session identifier, or null when the file holds no session
 */
export function parseSessionFilename(filename: string): string | null {
  if (!filename.endsWith(SESSION_FILE_EXTENSION)) {
    return null;
  }

  try {
    return decodeURIComponent(
      filename.slice(0, -SESSION_FILE_EXTENSION.length),
    );
  } catch {
    return null; // not a file of this store
  }
}

/**
 * lists sessions whose file has not changed for some time
 * @param storeDirectory base directory for session files
 * @param since point in time in milliseconds
 * @returns identifiers of the sessions
 */
export async function listSessionsUnchangedSince(
  storeDirectory: string,
  since: number,
): Promise<string[]> {
  const sessionIds = await Promise.all(
    (await readdir(storeDirectory)).map(async (filename) => {
      const sessionId = parseSessionFilename(filename);
      if (sessionId === null) {
        return [];
      }

      // the file may have been deleted in the meantime
      const file = await stat(join(storeDirectory, filename)).catch(() => null);

      return file && file.mtimeMs < since ? [sessionId] : [];
    }),
  );

  return sessionIds.flat();
}

/**
 * loads a single session from its json file
 * @param storeDirectory base directory for session files
 * @param sessionId unique identifier of the session
 * @returns session data, or null when there is none or it is corrupted
 */
export async function loadSessionFile(
  storeDirectory: string,
  sessionId: string,
): Promise<RecordedSessionData | null> {
  try {
    const data = await readFile(
      getSessionFilePath(storeDirectory, sessionId),
      'utf8',
    );

    const session = JSON.parse(data) as RecordedSessionData | null;

    // others may keep files in the directory too
    return Array.isArray(session?.events) ? session : null;
  } catch (error) {
    const { code = '' } = error as NodeJS.ErrnoException;
    if (error instanceof SyntaxError || MISSING_FILE_ERRORS.has(code)) {
      return null;
    }

    throw error;
  }
}

/**
 * saves a session to its json file
 *
 * the file is replaced as a whole, so that nobody reads one that is half written.
 * @param storeDirectory base directory for session files
 * @param data session data to save
 */
export async function saveSessionFile(
  storeDirectory: string,
  data: RecordedSessionData,
): Promise<void> {
  const filePath = getSessionFilePath(storeDirectory, data.id);
  const temporaryPath = `${filePath}.${randomUUID()}.tmp`;

  try {
    await writeFile(temporaryPath, JSON.stringify(data, null, 2), 'utf8');
    await rename(temporaryPath, filePath);
  } catch (error) {
    await rm(temporaryPath, { force: true });
    throw error;
  }
}

/**
 * deletes a session file, if there is one
 * @param storeDirectory base directory for session files
 * @param sessionId unique identifier of the session
 */
export async function deleteSessionFile(
  storeDirectory: string,
  sessionId: string,
): Promise<void> {
  await rm(getSessionFilePath(storeDirectory, sessionId), { force: true });
}
