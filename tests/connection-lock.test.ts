import { describe, expect, it } from 'vitest';
import { LockFileError, lockConnection, unlockConnection } from '../src/lock/connection-lock';

// Invented values; nothing here reaches any real script.
const connection = {
  url: 'https://script.google.com/macros/s/invented-test-deployment/exec',
  key: 'invented-test-key-invented-test-key-0000',
};
const PASSWORD = 'invented passphrase for tests only';

describe('connection lock', () => {
  it('unlocks with the right password and reveals nothing with a wrong one', async () => {
    const file = await lockConnection(connection, PASSWORD);
    expect(file).not.toContain('invented-test');
    expect(file).not.toContain(PASSWORD);

    const opened = await unlockConnection(file, PASSWORD);
    expect(opened?.connection).toEqual(connection);
    expect(opened?.key.extractable).toBe(false);
    expect(await unlockConnection(file, `${PASSWORD}!`)).toBeUndefined();
  });

  it('records its parameters, with a new salt and IV each time', async () => {
    const [a, b] = (await Promise.all([1, 2].map(() => lockConnection(connection, PASSWORD)))).map((f) => JSON.parse(f));
    expect(a).toMatchObject({
      format: 'calendar-connection',
      version: 1,
      kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: 600_000 },
      cipher: { name: 'AES-GCM', length: 256 },
    });
    expect(a.kdf.salt).not.toBe(b.kdf.salt);
    expect(a.cipher.iv).not.toBe(b.cipher.iv);
    expect(a.data).not.toBe(b.data);
  });

  it('refuses a file that is weaker than the minimum, absurdly large or damaged', async () => {
    // Refused before any key is derived, so none of these costs a derivation.
    const good = {
      format: 'calendar-connection',
      version: 1,
      kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: 600_000, salt: 'A'.repeat(22) + '==' },
      cipher: { name: 'AES-GCM', length: 256, iv: 'A'.repeat(16) },
      data: 'A'.repeat(64),
    };
    const kdf = (change: object) => ({ ...good, kdf: { ...good.kdf, ...change } });
    const cipher = (change: object) => ({ ...good, cipher: { ...good.cipher, ...change } });
    const bad = [
      'not json',
      '<!doctype html>',
      'null',
      { ...good, format: 'other' },
      { ...good, version: 2 },
      kdf({ iterations: 599_999 }),
      kdf({ iterations: 1_000_000_000 }),
      kdf({ iterations: '600000' }),
      kdf({ hash: 'SHA-1' }),
      kdf({ salt: 'AAAA' }),
      kdf({ salt: 'A'.repeat(4000) }),
      cipher({ name: 'AES-CBC' }),
      cipher({ length: 128 }),
      cipher({ iv: 'AAAA' }),
      { ...good, data: '' },
      { ...good, data: 'not base64!' },
      { ...good, data: 'A'.repeat(100_000) },
    ];
    for (const file of bad) {
      const text = typeof file === 'string' ? file : JSON.stringify(file);
      await expect(unlockConnection(text, PASSWORD), text.slice(0, 200)).rejects.toThrow(LockFileError);
    }
  });
});
