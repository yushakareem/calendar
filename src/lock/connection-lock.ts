/**
 * The connection lock: the sheet script's address and key, encrypted with the
 * family's password. The browser and the lock command both use this module, so
 * it depends only on Web Crypto, which both have.
 *
 * The locked file is JSON, and records how it was made:
 *   { "format": "calendar-connection", "version": 1,
 *     "kdf":    { "name": "PBKDF2", "hash": "SHA-256", "iterations": 600000, "salt": base64 },
 *     "cipher": { "name": "AES-GCM", "length": 256, "iv": base64 },
 *     "data":   base64 of the encrypted { "url", "key" } }
 * AES-GCM detects any change: other parameters or data just fail to unlock.
 */

export interface Connection {
  url: string;
  key: string;
}

const FORMAT = 'calendar-connection';
const VERSION = 1;
/** The fewest PBKDF2 iterations accepted, and the number used. */
export const MIN_ITERATIONS = 600_000;
/** More than this would freeze a phone for many seconds. */
const MAX_ITERATIONS = 10_000_000;
const SALT_BYTES = 16;
const MAX_SALT_BYTES = 64;
const IV_BYTES = 12;
/** AES-GCM adds 16 bytes; a connection is a few hundred. */
const MIN_DATA_BYTES = 17;
const MAX_DATA_BYTES = 4096;
const MAX_FILE_LENGTH = 8192;

/** A locked file that cannot be used, whatever the password. */
export class LockFileError extends Error {
  override name = 'LockFileError';
}

export interface LockedConnection {
  iterations: number;
  salt: Uint8Array<ArrayBuffer>;
  iv: Uint8Array<ArrayBuffer>;
  data: Uint8Array<ArrayBuffer>;
}

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

function fromBase64(text: unknown, min: number, max: number): Uint8Array<ArrayBuffer> {
  if (typeof text !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(text) || text.length % 4) throw new LockFileError('Not base64.');
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  if (bytes.length < min || bytes.length > max) throw new LockFileError('A value has an impossible length.');
  return bytes;
}

/** Reads a locked file and refuses parameters that are too weak or absurd, before any work is done. */
export function parseLocked(text: string): LockedConnection {
  if (text.length > MAX_FILE_LENGTH) throw new LockFileError('Too large.');
  let file: any;
  try {
    file = JSON.parse(text);
  } catch {
    throw new LockFileError('Not JSON.');
  }
  const { format, version, kdf, cipher, data } = file ?? {};
  if (format !== FORMAT || version !== VERSION) throw new LockFileError('Unknown format or version.');
  if (kdf?.name !== 'PBKDF2' || kdf.hash !== 'SHA-256') throw new LockFileError('Unknown key derivation.');
  if (cipher?.name !== 'AES-GCM' || cipher.length !== 256) throw new LockFileError('Unknown cipher.');
  const { iterations } = kdf;
  if (!Number.isInteger(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
    throw new LockFileError('The number of iterations is not acceptable.');
  }
  return {
    iterations,
    salt: fromBase64(kdf.salt, SALT_BYTES, MAX_SALT_BYTES),
    iv: fromBase64(cipher.iv, IV_BYTES, IV_BYTES),
    data: fromBase64(data, MIN_DATA_BYTES, MAX_DATA_BYTES),
  };
}

/** A key that can be kept and used, but never read out. */
async function deriveKey(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
  use: 'encrypt' | 'decrypt',
): Promise<CryptoKey> {
  // Devices differ in how they compose accented letters.
  const bytes = new TextEncoder().encode(password.normalize('NFKC'));
  const material = await crypto.subtle.importKey('raw', bytes, 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    [use],
  );
}

/** The text of a locked file, with a salt and IV never used before. */
export async function lockConnection({ url, key }: Connection, password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const cryptoKey = await deriveKey(password, salt, MIN_ITERATIONS, 'encrypt');
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    cryptoKey,
    new TextEncoder().encode(JSON.stringify({ url, key })),
  );
  const file = {
    format: FORMAT,
    version: VERSION,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: MIN_ITERATIONS, salt: toBase64(salt) },
    cipher: { name: 'AES-GCM', length: 256, iv: toBase64(iv) },
    data: toBase64(new Uint8Array(data)),
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}

/** The connection, or nothing if `key` is not the one the file was locked with. */
export async function openWithKey({ iv, data }: LockedConnection, key: CryptoKey): Promise<Connection | undefined> {
  let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
  } catch (error) {
    // What decryption reports when the key or the data is wrong.
    if (error instanceof Error && ['OperationError', 'InvalidAccessError'].includes(error.name)) return undefined;
    throw error;
  }
  let opened: any;
  try {
    opened = JSON.parse(new TextDecoder().decode(plain));
  } catch {
    // The message of a JSON error quotes the text, which here is secret.
    throw new LockFileError('No connection inside.');
  }
  const { url, key: scriptKey } = opened ?? {};
  if (typeof url !== 'string' || typeof scriptKey !== 'string' || !url || !scriptKey) {
    throw new LockFileError('No connection inside.');
  }
  return { url, key: scriptKey };
}

/** The connection and the key that opens this file, or nothing if the password is wrong. */
export async function unlockConnection(
  file: string,
  password: string,
): Promise<{ connection: Connection; key: CryptoKey } | undefined> {
  const locked = parseLocked(file);
  const key = await deriveKey(password, locked.salt, locked.iterations, 'decrypt');
  const connection = await openWithKey(locked, key);
  return connection && { connection, key };
}
