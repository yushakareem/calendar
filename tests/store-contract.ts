/** What every event store must do. #7 and #11 extend this for the write side. */
import { describe, expect, it } from 'vitest';
import type { EventRow } from '../src/core/events';
import type { EventStore } from '../src/core/store';

export function describeEventStore(name: string, open: (rows: EventRow[]) => Promise<EventStore>): void {
  const row: EventRow = { id: 'a', start_date: '2027-01-03', title: 'Test: dentist appointment' };

  describe(`${name} event store`, () => {
    it('lists the rows it holds', async () => {
      const store = await open([row]);
      expect(await store.list()).toEqual([row]);
    });

    it('lists rows it cannot understand too, so that they can be reported', async () => {
      const bad = { id: 'b', start_date: 'soon', title: '' };
      const store = await open([row, bad]);
      expect(await store.list()).toEqual([row, bad]);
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
      expect(await store.list()).toEqual([row]);
    });
  });
}
