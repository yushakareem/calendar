import { beforeAll, describe, expect, it } from 'vitest';
import { lockConnection } from '../src/lock/connection-lock';
import { type LockFile, type RememberStorage, createFamilyAccess, fetchLockFile } from '../src/lock/family-access';

// Invented values; nothing here reaches any real script.
const connection = {
  url: 'https://script.google.com/macros/s/invented-test-deployment/exec',
  key: 'invented-test-key-invented-test-key-0000',
};
const PASSWORD = 'invented passphrase for tests only';
const DAY = 24 * 60 * 60 * 1000;

let locked: string;
beforeAll(async () => {
  locked = await lockConnection(connection, PASSWORD);
});

function fakeStorage() {
  const storage = {
    record: undefined as unknown,
    read: async () => storage.record,
    write: async (record: unknown) => void (storage.record = record),
    remove: async () => void (storage.record = undefined),
  };
  return storage satisfies RememberStorage;
}

function setUp({ storage = fakeStorage() as RememberStorage, file = () => locked as string | undefined } = {}) {
  const clock = { time: Date.UTC(2027, 0, 1) };
  const access = createFamilyAccess({
    loadFile: async () => {
      const text = file();
      return text === undefined ? { status: 'not-set-up' } : { status: 'found', text };
    },
    storage,
    now: () => clock.time,
  });
  return { access, clock };
}

describe('remember me', () => {
  it('lets a remembered device in without the password, keeping no secret on it', async () => {
    const storage = fakeStorage();
    const { access } = setUp({ storage });
    expect(await access.unlock(PASSWORD, true)).toEqual({ status: 'unlocked', connection });

    const record = storage.record as { key: CryptoKey; expiresAt: number };
    expect(record.key.extractable).toBe(false);
    expect(record.expiresAt).toBe(Date.UTC(2027, 0, 31));
    const kept = JSON.stringify(record);
    for (const secret of [PASSWORD, connection.url, connection.key]) expect(kept).not.toContain(secret);
    expect(await access.resume()).toEqual(connection);
  });

  it('says when an open tab has outlived its 30 days, whether it remembered or was remembered', async () => {
    const storage = fakeStorage();
    const first = setUp({ storage });
    await first.access.unlock(PASSWORD, true);
    const later = setUp({ storage });
    later.clock.time += 10 * DAY;
    expect(await later.access.resume()).toEqual(connection);

    for (const [{ access, clock }, days] of [[first, 30], [later, 20]] as const) {
      clock.time += days * DAY - 1;
      expect(access.lapsed()).toBe(false);
      clock.time += 1;
      expect(access.lapsed()).toBe(true);
    }
  });

  it('never lapses a tab that was not remembered', async () => {
    const { access, clock } = setUp();
    await access.unlock(PASSWORD, false);
    clock.time += 365 * DAY;
    expect(access.lapsed()).toBe(false);

    await access.unlock(PASSWORD, true);
    await access.lock();
    clock.time += 365 * DAY;
    expect(access.lapsed()).toBe(false);
  });

  it('asks again after 30 days, and deletes the key', async () => {
    const storage = fakeStorage();
    const { access, clock } = setUp({ storage });
    await access.unlock(PASSWORD, true);

    clock.time += 30 * DAY - 1;
    expect(await access.resume()).toEqual(connection);
    clock.time += 1;
    expect(await access.resume()).toBeUndefined();
    expect(storage.record).toBeUndefined();
  });

  it('deletes a damaged record', async () => {
    const storage = fakeStorage();
    const { access, clock } = setUp({ storage });
    await access.unlock(PASSWORD, true);
    const { key, expiresAt } = storage.record as { key: CryptoKey; expiresAt: number };

    const damaged = [
      'nonsense',
      null,
      {},
      { key },
      { expiresAt },
      { key: 'not a key', expiresAt },
      { key, expiresAt: String(expiresAt) },
      { key, expiresAt: Infinity },
      // Further ahead than "Remember me" can have set it.
      { key, expiresAt: clock.time + 60 * DAY },
    ];
    for (const record of damaged) {
      storage.record = record;
      expect(await access.resume()).toBeUndefined();
      expect(storage.record).toBeUndefined();
    }
  });

  it('asks again once the file has been locked anew, even with the same password', async () => {
    const storage = fakeStorage();
    let text = locked;
    const { access } = setUp({ storage, file: () => text });
    await access.unlock(PASSWORD, true);

    text = await lockConnection(connection, PASSWORD);
    expect(await access.resume()).toBeUndefined();
    expect(storage.record).toBeUndefined();
  });

  it('forgets the device when locked, or when unlocked without "Remember me"', async () => {
    const storage = fakeStorage();
    const { access } = setUp({ storage });
    await access.unlock(PASSWORD, true);
    expect(await access.lock()).toBe(true);
    expect(storage.record).toBeUndefined();
    expect(await access.resume()).toBeUndefined();

    await access.unlock(PASSWORD, true);
    await access.unlock(PASSWORD, false);
    expect(storage.record).toBeUndefined();
  });

  it('keeps the key while the file cannot be had', async () => {
    const storage = fakeStorage();
    let text: string | undefined = locked;
    const { access } = setUp({ storage, file: () => text });
    await access.unlock(PASSWORD, true);
    for (const unusable of [undefined, 'half a fi']) {
      text = unusable;
      expect(await access.resume()).toBeUndefined();
      expect(storage.record).toBeDefined();
    }
  });

  it.each([
    ['there is no storage', undefined],
    ['storage fails', { read: fail, write: fail, remove: fail }],
  ])('still unlocks when %s, and says it could not remember', async (_, storage) => {
    const access = createFamilyAccess({ loadFile: async () => ({ status: 'found', text: locked }), storage });
    expect(await access.unlock(PASSWORD, true)).toEqual({ status: 'unlocked', connection, notRemembered: true });
    expect(await access.resume()).toBeUndefined();
    expect(await access.lock()).toBe(true);
  });

  it('admits it when a remembered key cannot be removed', async () => {
    const storage = fakeStorage();
    const { access } = setUp({ storage });
    await access.unlock(PASSWORD, true);
    Object.assign(storage, { read: fail, write: fail, remove: fail });
    expect(await access.lock()).toBe(false);
  });
});

async function fail(): Promise<never> {
  throw new Error('Storage is unavailable.');
}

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
