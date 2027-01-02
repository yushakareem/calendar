/**
 * The family's way in: unlocking with the password. Nothing is stored; the caller
 * holds the connection in memory only.
 */
import { type Connection, LockFileError, parseLocked, unlockConnection } from './connection-lock';

export type LockFile =
  | { status: 'found'; text: string }
  /** No connection has been published. */
  | { status: 'not-set-up' }
  /** It could not be fetched; trying again may work. */
  | { status: 'unreachable' };

/** Why the family cannot get in, whatever the password. */
type FileProblem = { status: 'not-set-up' | 'unreachable' | 'damaged' };

export type UnlockResult =
  | { status: 'unlocked'; connection: Connection }
  | { status: 'wrong-password' }
  | FileProblem;

export interface FamilyAccess {
  /** Whether there is a locked file that a password could open. */
  check(): Promise<{ status: 'ready' } | FileProblem>;
  unlock(password: string): Promise<UnlockResult>;
}

interface Options {
  loadFile(): Promise<LockFile>;
}

export function createFamilyAccess({ loadFile }: Options): FamilyAccess {
  async function read() {
    const file = await loadFile();
    if (file.status !== 'found') return file;
    try {
      parseLocked(file.text);
      return { status: 'found' as const, text: file.text };
    } catch (error) {
      if (error instanceof LockFileError) return { status: 'damaged' as const };
      throw error;
    }
  }

  return {
    async check() {
      const file = await read();
      return { status: file.status === 'found' ? 'ready' : file.status };
    },

    async unlock(password) {
      // Read afresh, in case the password was changed while the page was open.
      const file = await read();
      if (file.status !== 'found') return file;
      try {
        const connection = await unlockConnection(file.text, password);
        return connection ? { status: 'unlocked', connection } : { status: 'wrong-password' };
      } catch (error) {
        if (error instanceof LockFileError) return { status: 'damaged' };
        throw error;
      }
    },
  };
}

/**
 * Fetches the locked file, revalidating any cached copy so that a new password
 * applies at once. The Accept header stops Vite's servers answering a missing
 * file with the page itself.
 */
export async function fetchLockFile(
  url: string,
  request: (url: string, init?: RequestInit) => Promise<Response> = (u, init) => fetch(u, init),
): Promise<LockFile> {
  try {
    const response = await request(url, { cache: 'no-cache', headers: { Accept: 'application/json' } });
    if (response.status === 404) return { status: 'not-set-up' };
    if (!response.ok) return { status: 'unreachable' };
    return { status: 'found', text: await response.text() };
  } catch {
    return { status: 'unreachable' };
  }
}
