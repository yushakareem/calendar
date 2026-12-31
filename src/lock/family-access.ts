/**
 * The family's way in: unlocking with the password, and "Remember me". What is
 * remembered is the key that opens the current locked file, which cannot be read
 * out, and when it expires. Never the password or the connection.
 */
import { type Connection, LockFileError, openWithKey, parseLocked, unlockConnection } from './connection-lock';

export const REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;
/** An expiry this much further ahead than it could be is put down to a corrected clock. */
const CLOCK_SLACK_MS = 24 * 60 * 60 * 1000;
/** Storage that has not answered by now is treated as unavailable. */
const STORAGE_TIMEOUT_MS = 3000;

/** One record kept on this device. Any of these may reject, as in private browsing. */
export interface RememberStorage {
  /** Nothing if there is no record. */
  read(): Promise<unknown>;
  write(record: unknown): Promise<void>;
  remove(): Promise<void>;
}

export type LockFile =
  | { status: 'found'; text: string }
  /** No connection has been published. */
  | { status: 'not-set-up' }
  /** It could not be fetched; trying again may work. */
  | { status: 'unreachable' };

/** Why the family cannot get in, whatever the password. */
type FileProblem = { status: 'not-set-up' | 'unreachable' | 'damaged' };

export type UnlockResult =
  /** `notRemembered`: remembering was asked for and this device could not. */
  | { status: 'unlocked'; connection: Connection; notRemembered?: true }
  | { status: 'wrong-password' }
  | FileProblem;

export interface FamilyAccess {
  /** Whether there is a locked file that a password could open. */
  check(): Promise<{ status: 'ready' } | FileProblem>;
  unlock(password: string, remember: boolean): Promise<UnlockResult>;
  /** The connection, on a remembered device. */
  resume(): Promise<Connection | undefined>;
  /** Forgets this device. False if the remembered key may still be there. */
  lock(): Promise<boolean>;
  /** Whether this tab was let in for 30 days that are now over. */
  lapsed(): boolean;
}

interface Options {
  loadFile(): Promise<LockFile>;
  /** Absent where the device has none. */
  storage?: RememberStorage;
  now?: () => number;
}

interface Remembered {
  key: CryptoKey;
  expiresAt: number;
}

export function createFamilyAccess({ loadFile, storage, now = Date.now }: Options): FamilyAccess {
  /** Runs a storage operation, giving up if it does not answer. */
  function within<T>(run: (storage: RememberStorage) => Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Storage did not answer.')), STORAGE_TIMEOUT_MS);
    });
    const done = storage ? run(storage) : Promise.reject(new Error('No storage.'));
    return Promise.race([done, late]).finally(() => clearTimeout(timer));
  }

  /** Whether this device is known to hold a record. */
  let held = false;
  /** When this tab's remembered access ends; nothing if it was not remembered. */
  let until: number | undefined;

  async function forget(): Promise<boolean> {
    until = undefined;
    try {
      await within((s) => s.remove());
      held = false;
    } catch {
      // Storage that never worked, as in some private windows, holds nothing.
    }
    return !held;
  }

  async function remember(key: CryptoKey): Promise<boolean> {
    const expiresAt = now() + REMEMBER_MS;
    try {
      await within((s) => s.write({ key, expiresAt } satisfies Remembered));
      held = true;
      until = expiresAt;
      return true;
    } catch {
      await forget();
      return false;
    }
  }

  function usable(record: unknown): record is Remembered {
    const { key, expiresAt } = (record ?? {}) as Partial<Remembered>;
    return (
      typeof expiresAt === 'number' &&
      now() < expiresAt &&
      expiresAt <= now() + REMEMBER_MS + CLOCK_SLACK_MS &&
      typeof key === 'object' &&
      key?.extractable === false &&
      key.algorithm?.name === 'AES-GCM' &&
      key.usages.includes('decrypt')
    );
  }

  async function read() {
    const file = await loadFile();
    if (file.status !== 'found') return file;
    try {
      return { status: 'found' as const, text: file.text, locked: parseLocked(file.text) };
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

    async unlock(password, rememberMe) {
      // Read afresh, in case the password was changed while the page was open.
      const file = await read();
      if (file.status !== 'found') return file;
      let opened: Awaited<ReturnType<typeof unlockConnection>>;
      try {
        opened = await unlockConnection(file.text, password);
      } catch (error) {
        if (error instanceof LockFileError) return { status: 'damaged' };
        throw error;
      }
      if (!opened) return { status: 'wrong-password' };
      const { connection, key } = opened;
      const unlocked = { status: 'unlocked', connection } as const;
      if (!rememberMe) await forget();
      else if (!(await remember(key))) return { ...unlocked, notRemembered: true };
      return unlocked;
    },

    async resume() {
      until = undefined;
      let record: unknown;
      try {
        record = await within((s) => s.read());
      } catch {
        return undefined;
      }
      if (record === undefined) return undefined;
      held = true;
      if (!usable(record)) {
        await forget();
        return undefined;
      }
      // A file that is missing or unreadable for now says nothing about the key.
      const file = await read();
      if (file.status !== 'found') return undefined;
      try {
        const connection = await openWithKey(file.locked, record.key);
        if (!connection) await forget();
        else until = record.expiresAt;
        return connection;
      } catch (error) {
        if (error instanceof LockFileError) return undefined;
        throw error;
      }
    },

    lock: forget,

    lapsed: () => until !== undefined && now() >= until,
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
