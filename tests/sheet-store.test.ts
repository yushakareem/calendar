import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addOnce } from '../src/core/store';
import { createSheetStore } from '../src/sheet-store';
import { CONNECTION, type Fault, openSheet } from './sheet-server';
import { describeEventStore } from './store-contract';

describeEventStore(
  'sheet',
  async (rows, categories) => openSheet(rows, { categories }).store,
  async () => createSheetStore(CONNECTION, { request: () => Promise.reject(new TypeError('offline')) }),
);

const row = { id: 'lunch-0001', start_date: '2027-01-03', title: 'Test: lunch' };
const values = { start_date: '2027-01-03', title: 'Test: late lunch' };
const temporary = { ok: false, reason: 'temporary' };

describe('a request to the sheet', () => {
  it('is a POST of plain text that a browser sends without a preflight, and tells nothing else', async () => {
    const { store, requests } = openSheet([row]);
    await store.list();
    const [{ url, init }] = requests;
    expect(url).toBe(CONNECTION.url);
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer' });
    expect(typeof init.body).toBe('string');
    expect(init.headers).toBeUndefined();
  });
});

/** The reason every operation gives when the script's answer is always `fault`. */
async function reasons(fault: Fault) {
  const { store, next } = openSheet([row]);
  // More than one each: a refused request may be followed by a list, to see why.
  next(...Array<Fault>(8).fill(fault));
  const listing = await store.list().catch((error) => error);
  return [listing.refusal, await store.add(values), await store.edit(row, values), await store.delete(row)];
}

const everywhere = (failure: object) => [failure, ...Array(3).fill({ ok: false, ...failure })];
const json = (body: object) => ({ body: JSON.stringify(body) });

describe('failures', () => {
  it.each([
    ['another write is running', json({ ok: false, error: 'busy' })],
    ['the script failed', json({ ok: false, error: 'server_error' })],
    ['an HTML error page', { body: '<!DOCTYPE html><title>Error</title>' }],
    ['an error status', { body: 'Service unavailable', status: 503 }],
    ['JSON that is not a reply', { body: 'null' }],
    ['a success without its contents', json({ ok: true })],
    ['no network', 'offline' as const],
  ])('are temporary when %s', async (name, fault) => {
    const found = await reasons(fault);
    // A delete needs no contents to have succeeded.
    if (name === 'a success without its contents') found.pop();
    expect(found).toEqual(everywhere({ reason: 'temporary' }).slice(0, found.length));
  });

  it.each(['unauthorized', 'invalid_request'] as const)('are reported as %s', async (reason) => {
    expect(await reasons(json({ ok: false, error: reason }))).toEqual(everywhere({ reason }));
  });

  it('name the columns the sheet is missing', async () => {
    const failure = { reason: 'missing_columns', columns: ['title', 'color'] };
    expect(await reasons(json({ ok: false, error: failure.reason, columns: failure.columns }))).toEqual(everywhere(failure));
  });

  it('say that a wrong key is refused, without quoting it or the address', async () => {
    const { store } = openSheet([row], { key: 'invented-wrong-key' });
    const error = await store.list().catch((e) => e);
    expect(error.refusal).toEqual({ reason: 'unauthorized' });
    const said = `${error.message} ${error.stack} ${JSON.stringify(error)}`;
    for (const secret of ['invented-wrong-key', 'script.google.com']) expect(said).not.toContain(secret);
  });
});

describe('a slow or abandoned request', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('is given up after the timeout, as a temporary failure', async () => {
    const { store, next, requests } = openSheet([row], { timeoutMs: 20_000 });
    next('silence');
    const result = store.delete(row);
    await vi.advanceTimersByTimeAsync(19_999);
    expect(requests[0].init.signal!.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toEqual(temporary);
  });

  it('is given up when the store is disposed of, after which nothing more is sent', async () => {
    const { store, next, requests } = openSheet([row]);
    next('silence');
    const waiting = store.delete(row);
    store.dispose();
    expect(await waiting).toEqual(temporary);
    expect(await store.add(values)).toEqual(temporary);
    await expect(store.list()).rejects.toThrow();
    expect(requests).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});

const titles = (app: ReturnType<typeof openSheet>['app']) => app.shown().map((cells) => cells[5]);

describe('a change retried after its reply was lost', () => {
  it('counts an edit that had arrived as saved', async () => {
    const { store, app, next } = openSheet([row]);
    next('reply-lost');
    expect(await store.edit(row, values)).toEqual(temporary);
    expect(await store.edit(row, values)).toMatchObject({ ok: true, row: { id: row.id, title: values.title } });
    expect(titles(app)).toEqual([values.title]);
  });

  it('counts a delete that had arrived as done, also after further failures', async () => {
    const { store, next } = openSheet([row]);
    next('reply-lost', 'offline', json({ ok: false, error: 'busy' }));
    for (let i = 0; i < 3; i++) expect(await store.delete(row)).toEqual(temporary);
    expect(await store.delete(row)).toEqual({ ok: true });
  });

  it('is still a conflict when someone else has changed the row since', async () => {
    const { store, app, next } = openSheet([row]);
    next('reply-lost');
    await store.edit(row, values);
    app.send({ op: 'edit', previous: { ...row, ...values }, event: { ...values, title: 'Test: theirs' } });
    expect(await store.edit(row, values)).toMatchObject({ reason: 'conflict', current: { title: 'Test: theirs' } });
    expect(titles(app)).toEqual(['Test: theirs']);
  });

  it('is still a conflict when what is now sent differs from what was lost', async () => {
    const { store, next } = openSheet([row]);
    next('reply-lost');
    await store.edit(row, values);
    expect(await store.edit(row, { ...values, title: 'Test: other words' })).toMatchObject({ reason: 'conflict' });
  });

  it('is not assumed for a change this store never sent, or one that was answered', async () => {
    const elsewhere = { ...values, id: row.id };
    const untried = openSheet([elsewhere]);
    expect(await untried.store.edit(row, values)).toMatchObject({ reason: 'conflict' });
    expect(await openSheet().store.delete(row)).toEqual({ ok: false, reason: 'not_found' });

    // Lost, then answered: nothing is outstanding any more.
    const { store, next } = openSheet([row]);
    next('reply-lost');
    await store.delete(row);
    await store.delete(row);
    expect(await store.delete(row)).toEqual({ ok: false, reason: 'not_found' });
  });

  it('is done once when the first try never arrived', async () => {
    const { store, app, next } = openSheet([row]);
    next('offline');
    await store.edit(row, values);
    expect(await store.edit(row, values)).toMatchObject({ ok: true });
    expect(titles(app)).toEqual([values.title]);
  });
});

describe('an add tried again after its reply was lost', () => {
  const id = 'retry-id-0001';
  const changed = { ...values, title: 'Test: better words' };

  async function lost() {
    const sheet = openSheet();
    sheet.next('reply-lost');
    expect(await sheet.store.add(values, id)).toEqual(temporary);
    return sheet;
  }

  it('is not added twice', async () => {
    const { store, app } = await lost();
    expect(await addOnce(store, id, values, [values])).toMatchObject({ ok: true, row: { id } });
    expect(titles(app)).toEqual([values.title]);
  });

  it('takes what was typed since', async () => {
    const { store, app } = await lost();
    expect(await addOnce(store, id, changed, [values])).toMatchObject({ ok: true, row: { title: changed.title } });
    expect(titles(app)).toEqual([changed.title]);
  });

  it('leaves what someone else has done to it since, and says so', async () => {
    const { store, app } = await lost();
    app.send({ op: 'edit', previous: { id, ...values }, event: { ...values, title: 'Test: theirs' } });
    expect(await addOnce(store, id, values, [values])).toMatchObject({
      ok: false,
      reason: 'conflict',
      current: { id, title: 'Test: theirs' },
    });
    expect(titles(app)).toEqual(['Test: theirs']);
  });
});

describe('with the script as it was before categories', () => {
  const script = new URL('./published-84e865d/Code.gs', import.meta.url);
  const old = { ...row, color: 'red' };
  const outdated = { ok: false, reason: 'outdated_script' };

  it('still lists the events, and says that the script is out of date', async () => {
    const { store } = openSheet([old], { script });
    expect(await store.list()).toEqual({
      rows: [{ ...row, end_date: '', start_time: '', duration: '', category: '' }],
      categories: [],
      outdated: true,
    });
  });

  it('changes nothing, so that no colour is erased, and sends nothing to be refused', async () => {
    const { store, app, requests } = openSheet([old], { script });
    const [seen] = (await store.list()).rows;
    const category = { name: 'Work', color: 'blue' };
    expect(await store.add(values)).toEqual(outdated);
    expect(await store.edit(seen, values)).toEqual(outdated);
    expect(await store.delete(seen)).toEqual(outdated);
    expect(await store.addCategory(category)).toEqual(outdated);
    expect(await store.editCategory(category, category)).toEqual(outdated);
    expect(await store.deleteCategory(category)).toEqual(outdated);
    expect(requests).toHaveLength(1);
    expect(app.writes).toEqual([]);
  });

  it('says so even for a change tried before anything was listed', async () => {
    const { store } = openSheet([old], { script });
    expect(await store.addCategory({ name: 'Work', color: 'blue' })).toEqual(outdated);
    expect(await store.add({ ...values, category: '' })).toEqual(outdated);
  });
});

describe('a category change retried after its reply was lost', () => {
  const work = { name: 'Work', color: 'blue' };
  const home = { name: 'Home', color: 'maroon' };
  const job = { name: 'Job', color: 'navy' };
  const inWork = { ...row, category: 'Work' };
  const open = () => openSheet([inWork], { categories: [work, home] });
  const category = (app: ReturnType<typeof openSheet>['app']) => app.shown()[0][7];

  it.each([
    ['rename', job, 'Job'],
    ['recolouring', { name: 'Work', color: 'teal' }, 'Work'],
    ['respelling', { name: 'WORK', color: 'blue' }, 'WORK'],
  ])('counts a %s that had arrived as done', async (_, next, name) => {
    const { store, app, next: fault } = open();
    fault('reply-lost');
    expect(await store.editCategory(work, next)).toEqual(temporary);
    expect(await store.editCategory(work, next)).toEqual({ ok: true, categories: [next, home] });
    expect(category(app)).toBe(name);
  });

  it('counts a delete that had arrived as done', async () => {
    const { store, app, next } = open();
    next('reply-lost');
    expect(await store.deleteCategory(work)).toEqual(temporary);
    expect(await store.deleteCategory(work)).toEqual({ ok: true, categories: [home] });
    expect(category(app)).toBe('');
  });

  it('is not assumed to have worked when the list says otherwise', async () => {
    const { store, app, next } = open();
    next('offline');
    await store.editCategory(work, job);
    app.send({ op: 'delete_category', previous: work });
    expect(await store.editCategory(work, job)).toMatchObject({ ok: false, reason: 'not_found' });
    expect(await openSheet([], { categories: [job] }).store.editCategory(work, job)).toMatchObject({ reason: 'not_found' });
  });

  it('counts an event saved as saved, although its category has been renamed since', async () => {
    const { store, app, next } = open();
    next('reply-lost');
    const values = { ...inWork, title: 'Test: mine' };
    await store.edit(inWork, values);
    app.send({ op: 'edit_category', previous: work, category: job });
    expect(await store.edit(inWork, values)).toMatchObject({ ok: true, row: { title: 'Test: mine', category: 'Job' } });
  });

  it('lists events and categories in one request', async () => {
    const { store, requests } = open();
    expect(await store.list()).toMatchObject({ rows: [{ category: 'Work' }], categories: [work, home] });
    expect(requests).toHaveLength(1);
  });
});
