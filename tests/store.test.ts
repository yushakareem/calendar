import { describe, expect, it } from 'vitest';
import { readRows } from '../src/core/events';
import { sampleRows } from '../src/core/sample-events';
import { createGuestStore } from '../src/core/store';
import { describeEventStore } from './store-contract';

describeEventStore('guest', async (rows) => createGuestStore(rows));

describe('sample events', () => {
  it('can all be understood, and are plainly invented', () => {
    const { events, errors } = readRows(sampleRows);
    expect(errors).toEqual([]);
    expect(events.every((e) => e.title.startsWith('Test: '))).toBe(true);
    expect(new Set(events.map((e) => e.id)).size).toBe(events.length);
    expect(new Set(events.map((e) => e.start.year))).toEqual(new Set([2027, 2028]));
  });
});
