import { beforeAll, describe, expect, it } from 'vitest';
import { lockConnection } from '../src/lock/connection-lock';
import { type LockFile, createFamilyAccess, fetchLockFile } from '../src/lock/family-access';

// Invented values; nothing here reaches any real script.
const connection = {
  url: 'https://script.google.com/macros/s/invented-test-deployment/exec',
  key: 'invented-test-key-invented-test-key-0000',
};
const PASSWORD = 'invented passphrase for tests only';
let locked: string;
beforeAll(async () => {
  locked = await lockConnection(connection, PASSWORD);
});

const withFile = (file: () => string) => createFamilyAccess({ loadFile: async () => ({ status: 'found', text: file() }) });

describe('unlocking', () => {
  it('lets the family in with the password, and not with a wrong one', async () => {
    const access = withFile(() => locked);
    expect(await access.unlock(`${PASSWORD}!`)).toEqual({ status: 'wrong-password' });
    expect(await access.unlock(PASSWORD)).toEqual({ status: 'unlocked', connection });
  });

  it('reads the file at each unlock, so a new password applies at once', async () => {
    let text = locked;
    const access = withFile(() => text);
    expect((await access.unlock(PASSWORD)).status).toBe('unlocked');
    text = await lockConnection(connection, 'another invented passphrase for tests');
    expect((await access.unlock(PASSWORD)).status).toBe('wrong-password');
  });
});

describe('the locked file', () => {
  it('is reported as not set up, unreachable or damaged, before any password is asked', async () => {
    const check = (file: LockFile) => createFamilyAccess({ loadFile: async () => file }).check();
    expect(await check({ status: 'found', text: locked })).toEqual({ status: 'ready' });
    expect(await check({ status: 'not-set-up' })).toEqual({ status: 'not-set-up' });
    expect(await check({ status: 'unreachable' })).toEqual({ status: 'unreachable' });
    expect(await check({ status: 'found', text: '{}' })).toEqual({ status: 'damaged' });
  });

  it('is fetched afresh each time, and a missing one differs from a failed request', async () => {
    const asked: [string, RequestInit | undefined][] = [];
    const reply = (status: number, body = '') =>
      fetchLockFile('/calendar/connection.lock.json', async (url, init) => {
        asked.push([url, init]);
        return new Response(body, { status });
      });
    expect(await reply(200, 'text')).toEqual({ status: 'found', text: 'text' });
    expect(await reply(404)).toEqual({ status: 'not-set-up' });
    expect(await reply(503)).toEqual({ status: 'unreachable' });
    expect(await fetchLockFile('x', () => Promise.reject(new TypeError('offline')))).toEqual({ status: 'unreachable' });
    expect(asked[0]).toEqual([
      '/calendar/connection.lock.json',
      { cache: 'no-cache', headers: { Accept: 'application/json' } },
    ]);
  });
});
