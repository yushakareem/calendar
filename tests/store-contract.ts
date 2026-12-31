/**
 * What every event store must do. A second store (#11) runs these too: pass an
 * `open` that resolves to a store holding `rows`, and `openBroken` for one whose
 * backend cannot be reached for now.
 */
import { describe, expect, it } from 'vitest';
import { COLUMNS, type EventRow } from '../src/core/events';
import type { EventStore, SaveResult } from '../src/core/store';

/** Every column, so that an empty cell and a missing one compare as the same. */
const full = (row: EventRow) => Object.fromEntries(COLUMNS.map((column) => [column, row[column] ?? '']));
const listed = async (store: EventStore) => (await store.list()).map(full);

function saved(result: SaveResult): EventRow {
  if (!result.ok) throw new Error(`not saved: ${result.reason}`);
  return result.row;
}

type Open = (rows: EventRow[]) => Promise<EventStore>;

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
      const ids = (await store.list()).map((r) => r.id);
      expect(ids.every(Boolean)).toBe(true);
      expect(new Set(ids).size).toBe(3);
    });

    it('cannot be changed through the rows it was given or has listed', async () => {
      const given = { ...row };
      const store = await open([given]);
      given.title = 'Test: changed';
      Object.assign((await store.list())[0], { title: 'Test: changed' });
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
      expect(await store.list()).toHaveLength(2);
    });

    it('replaces every value of an edited row, keeping its id', async () => {
      const store = await open([{ ...row, start_time: '09:00', color: 'red' }]);
      const [seen] = await store.list();
      const edited = saved(await store.edit(seen, { start_date: '2027-01-05', title: 'Test: moved' }));
      const expected = full({ id: 'a', start_date: '2027-01-05', title: 'Test: moved' });
      expect(full(edited)).toEqual(expected);
      expect(await listed(store)).toEqual([expected]);
    });

    it('refuses to edit or delete a row that has changed since it was seen, and says what it is now', async () => {
      const store = await open([row]);
      const [seen] = await store.list();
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
      expect(await store.delete((await store.list())[0])).toEqual({ ok: true });
      expect(await listed(store)).toEqual([full(other)]);
    });

    it('says so when the row to edit or delete is no longer there', async () => {
      const store = await open([row]);
      const [seen] = await store.list();
      await store.delete(seen);
      expect(await store.edit(seen, values)).toEqual({ ok: false, reason: 'not_found' });
      expect(await store.delete(seen)).toEqual({ ok: false, reason: 'not_found' });
      expect(await store.list()).toEqual([]);
    });

    it('takes an empty cell and a missing one as the same', async () => {
      const store = await open([row]);
      const [seen] = await store.list();
      expect(await store.delete({ ...seen, end_date: '', color: '' })).toEqual({ ok: true });
    });

    it.runIf(openBroken)('reports a temporary failure instead of rejecting', async () => {
      const store = await openBroken!([row]);
      const failure = { ok: false, reason: 'temporary' };
      expect(await store.add(values)).toEqual(failure);
      expect(await store.edit(row, values)).toEqual(failure);
      expect(await store.delete(row)).toEqual(failure);
      await expect(store.list()).rejects.toMatchObject({ refusal: { reason: 'temporary' } });
    });
  });
}
