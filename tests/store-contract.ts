/**
 * What every event store must do. A second store (#11) runs these too: pass an
 * `open` that resolves to a store holding `rows`, and `openBroken` for one whose
 * backend cannot be reached for now.
 */
import { describe, expect, it } from 'vitest';
import { COLUMNS, type EventRow } from '../src/core/events';
import type { Category } from '../src/core/categories';
import type { EventStore, SaveResult } from '../src/core/store';

/** Every column, so that an empty cell and a missing one compare as the same. */
const full = (row: EventRow) => Object.fromEntries(COLUMNS.map((column) => [column, row[column] ?? '']));
const rowsOf = async (store: EventStore) => (await store.list()).rows;
const listed = async (store: EventStore) => (await rowsOf(store)).map(full);
const names = async (store: EventStore) => (await rowsOf(store)).map((row) => row.category ?? '');

function saved(result: SaveResult): EventRow {
  if (!result.ok) throw new Error(`not saved: ${result.reason}`);
  return result.row;
}

const work: Category = { name: 'Work', color: 'blue' };
const home: Category = { name: 'Home', color: 'maroon' };

type Open = (rows: EventRow[], categories?: Category[]) => Promise<EventStore>;

export function describeEventStore(name: string, open: Open, openBroken?: Open): void {
  const row: EventRow = { id: 'a', start_date: '2027-01-03', title: 'Test: dentist appointment' };

  describe(`${name} event store`, () => {
    it('lists the rows it holds', async () => {
      const store = await open([row]);
      expect(await listed(store)).toEqual([full(row)]);
    });

    it('lists rows it cannot understand too, so that they can be reported', async () => {
      const bad = { id: 'b', start_date: 'soon', title: '' };
      const store = await open([row, bad]);
      expect(await listed(store)).toEqual([full(row), full(bad)]);
    });

    it('gives every row without an id one of its own', async () => {
      const store = await open([row, { ...row, id: '' }, { start_date: '2027-01-04', title: 'Test: walk' }]);
      const ids = (await rowsOf(store)).map((r) => r.id);
      expect(ids.every(Boolean)).toBe(true);
      expect(new Set(ids).size).toBe(3);
    });

    it('cannot be changed through the rows it was given or has listed', async () => {
      const given = { ...row };
      const store = await open([given]);
      given.title = 'Test: changed';
      Object.assign((await rowsOf(store))[0], { title: 'Test: changed' });
      expect(await listed(store)).toEqual([full(row)]);
    });

    const values = { start_date: '2027-02-05', start_time: '14:20', duration: '1h 30m', title: 'Test: walk' };

    it('adds an event and resolves to the new row, with an id', async () => {
      const store = await open([row]);
      const added = saved(await store.add(values));
      expect(added.id).toBeTruthy();
      expect(added.id).not.toBe('a');
      expect(full(added)).toEqual(full({ ...values, id: added.id }));
      expect(await listed(store)).toEqual([full(row), full(added)]);
    });

    it('adds only once when an add with the same id is repeated, and says what it holds', async () => {
      const store = await open([row]);
      const first = await store.add(values, 'retry-id-1');
      expect(first).not.toHaveProperty('duplicate', true);
      const second = await store.add({ ...values, title: 'Test: changed' }, 'retry-id-1');
      expect(second).toMatchObject({ ok: true, duplicate: true });
      expect(full(saved(second))).toEqual(full({ ...values, id: 'retry-id-1' }));
      expect(await rowsOf(store)).toHaveLength(2);
    });

    it('replaces every value of an edited row, keeping its id', async () => {
      const store = await open([{ ...row, start_time: '09:00' }]);
      const [seen] = await rowsOf(store);
      const edited = saved(await store.edit(seen, { start_date: '2027-01-05', title: 'Test: moved' }));
      const expected = full({ id: 'a', start_date: '2027-01-05', title: 'Test: moved' });
      expect(full(edited)).toEqual(expected);
      expect(await listed(store)).toEqual([expected]);
    });

    it('refuses to edit or delete a row that has changed since it was seen, and says what it is now', async () => {
      const store = await open([row]);
      const [seen] = await rowsOf(store);
      const current = saved(await store.edit(seen, { start_date: '2027-01-03', title: 'Test: first change' }));

      const edit = await store.edit(seen, { start_date: '2027-01-03', title: 'Test: second change' });
      const removal = await store.delete(seen);
      for (const result of [edit, removal]) {
        expect(result).toMatchObject({ ok: false, reason: 'conflict' });
        expect(!result.ok && result.reason === 'conflict' && full(result.current)).toEqual(full(current));
      }
      expect(await listed(store)).toEqual([full(current)]);
    });

    it('deletes a row', async () => {
      const other = { ...row, id: 'b' };
      const store = await open([row, other]);
      expect(await store.delete((await rowsOf(store))[0])).toEqual({ ok: true });
      expect(await listed(store)).toEqual([full(other)]);
    });

    it('says so when the row to edit or delete is no longer there', async () => {
      const store = await open([row]);
      const [seen] = await rowsOf(store);
      await store.delete(seen);
      expect(await store.edit(seen, values)).toEqual({ ok: false, reason: 'not_found' });
      expect(await store.delete(seen)).toEqual({ ok: false, reason: 'not_found' });
      expect(await rowsOf(store)).toEqual([]);
    });

    it('takes an empty cell and a missing one as the same', async () => {
      const store = await open([row]);
      const [seen] = await rowsOf(store);
      expect(await store.delete({ ...seen, end_date: '', category: '' })).toEqual({ ok: true });
    });

    it.runIf(openBroken)('reports a temporary failure instead of rejecting', async () => {
      const store = await openBroken!([row]);
      const failure = { ok: false, reason: 'temporary' };
      expect(await store.add(values)).toEqual(failure);
      expect(await store.edit(row, values)).toEqual(failure);
      expect(await store.delete(row)).toEqual(failure);
      for (const change of [store.addCategory(work), store.editCategory(work, home), store.deleteCategory(work)]) {
        expect(await change).toEqual(failure);
      }
      await expect(store.list()).rejects.toMatchObject({ refusal: { reason: 'temporary' } });
    });
  });

  describe(`${name} event store's categories`, () => {
    const inWork = { ...row, category: 'Work' };
    const values = { start_date: '2027-01-03', title: 'Test: moved' };
    const both = () => open([inWork, { ...row, id: 'b', category: 'Home' }], [work, home]);

    it('lists them with the rows', async () => {
      const store = await both();
      expect((await store.list()).categories).toEqual([work, home]);
    });

    it('adds one, and does not mind being asked twice', async () => {
      const store = await open([], [work]);
      expect(await store.addCategory(home)).toMatchObject({ ok: true, categories: [work, home] });
      expect(await store.addCategory(home)).toMatchObject({ ok: true, categories: [work, home] });
      expect(await store.addCategory({ name: 'HOME', color: 'teal' })).toMatchObject({ ok: false, reason: 'name_taken' });
      expect((await store.list()).categories).toEqual([work, home]);
    });

    it('renames one together with its events', async () => {
      const store = await both();
      const job = { name: 'Job', color: 'navy' };
      expect(await store.editCategory(work, job)).toEqual({ ok: true, categories: [job, home] });
      expect(await names(store)).toEqual(['Job', 'Home']);
    });

    it('deletes one, leaving its events without a category', async () => {
      const store = await both();
      expect(await store.deleteCategory(work)).toEqual({ ok: true, categories: [home] });
      expect(await names(store)).toEqual(['', 'Home']);
    });

    it('refuses to overwrite a change to a category, and says what it is now', async () => {
      const store = await both();
      const now = { name: 'Work', color: 'olive' };
      await store.editCategory(work, now);
      const conflict = { ok: false, reason: 'conflict', current: now };
      expect(await store.editCategory(work, { name: 'Job', color: 'navy' })).toMatchObject(conflict);
      expect(await store.deleteCategory(work)).toMatchObject(conflict);
    });

    it('says when a category is gone, or a name is taken', async () => {
      const store = await both();
      expect(await store.editCategory(work, { ...work, name: 'home' })).toMatchObject({ reason: 'name_taken' });
      await store.deleteCategory(work);
      expect(await store.editCategory(work, work)).toMatchObject({ reason: 'not_found' });
      expect(await store.deleteCategory(work)).toMatchObject({ reason: 'not_found' });
    });

    it('does not put an event in a category that is not there', async () => {
      const store = await both();
      const refused = { ok: false, reason: 'unknown_category' };
      const [seen] = await rowsOf(store);
      expect(await store.add({ ...values, category: 'Gone' })).toEqual(refused);
      expect(await store.edit(seen, { ...values, category: 'Gone' })).toEqual(refused);
    });

    it('keeps the category of an edit that does not change it', async () => {
      const store = await both();
      const [seen] = await rowsOf(store);
      expect(saved(await store.edit(seen, values)).category).toBe('Work');
    });

    it('lets an old view of an event be saved after a rename, keeping the new name', async () => {
      const store = await both();
      const [seen] = await rowsOf(store);
      await store.editCategory(work, { name: 'Job', color: 'blue' });
      expect(saved(await store.edit(seen, { ...values, category: 'Work' })).category).toBe('Job');
    });

    it('is a conflict when two have chosen different categories for an event', async () => {
      const store = await open([inWork], [work, home, { name: 'Sport', color: 'teal' }]);
      const [seen] = await rowsOf(store);
      await store.edit(seen, { ...seen, category: 'Home' });
      expect(await store.edit(seen, { ...values, category: 'Sport' })).toMatchObject({
        reason: 'conflict',
        current: { category: 'Home' },
      });
      expect(await store.delete(seen)).toMatchObject({ reason: 'conflict' });
    });
  });
}
