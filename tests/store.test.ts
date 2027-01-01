import { describe, expect, it } from 'vitest';
import { readRows } from '../src/core/events';
import { readCategories } from '../src/core/categories';
import { sampleCategories, sampleRows } from '../src/core/sample-events';
import { createGuestStore } from '../src/core/store';
import { describeEventStore } from './store-contract';

describeEventStore('guest', async (rows, categories) => createGuestStore(rows, categories));

describe('sample events', () => {
  it('can all be understood, and are plainly invented', () => {
    const { events, errors } = readRows(sampleRows, sampleCategories);
    expect(errors).toEqual([]);
    expect(events.every((e) => e.title.startsWith('Test: '))).toBe(true);
    expect(new Set(events.map((e) => e.id)).size).toBe(events.length);
    expect(new Set(events.map((e) => e.start.year))).toEqual(new Set([2027, 2028]));
  });

  it('have invented categories that show several colours, with some events in none', () => {
    expect(readCategories(sampleCategories).problems).toEqual([]);
    const shown = new Set(readRows(sampleRows, sampleCategories).events.map((e) => e.colour));
    expect(shown.size).toBeGreaterThanOrEqual(5);
    expect(shown).toContain('grey');
  });
});
