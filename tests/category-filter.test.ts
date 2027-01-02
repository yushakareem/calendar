import { describe, expect, it } from 'vitest';
import { createCategoryFilter } from '../src/core/category-filter';
import type { EventRow } from '../src/core/events';

const categories = [
  { name: 'Work', color: 'blue' },
  { name: 'Home', color: 'dark green' },
];

const rows: EventRow[] = [
  { id: 'a', start_date: '2027-03-10', title: 'Test: work', category: 'work ' },
  { id: 'b', start_date: '2027-03-10', title: 'Test: home', category: 'Home' },
  { id: 'c', start_date: '2027-03-10', title: 'Test: none' },
  { id: 'd', start_date: '2027-03-10', title: 'Test: dash', category: '-' },
  { id: 'e', start_date: '2027-03-10', title: 'Test: by hand', category: 'Typed by hand' },
];

const shown = (filter: ReturnType<typeof createCategoryFilter>, list = categories) =>
  filter.events(rows, list).map((e) => e.title.slice('Test: '.length));

describe('which categories are shown', () => {
  it('shows every event at first, in its colour', () => {
    const filter = createCategoryFilter();
    expect(shown(filter)).toEqual(['work', 'home', 'none', 'dash', 'by hand']);
    expect(filter.events(rows, categories)[0].colour).toBe('blue');
    expect(filter.count).toBe(0);
  });

  it('leaves out a hidden category, whatever its capitals and spaces', () => {
    const filter = createCategoryFilter();
    filter.setHidden('Work', true);
    expect(shown(filter)).toEqual(['home', 'none', 'dash', 'by hand']);
    expect(filter.isHidden(' WORK')).toBe(true);
    expect(filter.count).toBe(1);
    filter.setHidden('work', false);
    expect(shown(filter)).toHaveLength(5);
  });

  it('counts events with no category, or one not in the list, as "No category"', () => {
    const filter = createCategoryFilter();
    filter.setHidden('', true);
    expect(shown(filter)).toEqual(['work', 'home']);
    expect(filter.count).toBe(1);
  });

  it('shows everything again', () => {
    const filter = createCategoryFilter();
    filter.setHidden('', true);
    filter.setHidden('Home', true);
    expect(filter.count).toBe(2);
    filter.showAll();
    expect(filter.count).toBe(0);
    expect(shown(filter)).toHaveLength(5);
  });

  it('keeps a category renamed here hidden under its new name', () => {
    const filter = createCategoryFilter();
    filter.setHidden('Work', true);
    filter.renamed('Work', 'Sport');
    filter.prune([{ name: 'Sport', color: 'blue' }, categories[1]]);
    expect(filter.isHidden('Sport')).toBe(true);
    expect(filter.count).toBe(1);
  });

  it('keeps it hidden when only the capitals change', () => {
    const filter = createCategoryFilter();
    filter.setHidden('Work', true);
    filter.renamed('Work', 'WORK');
    expect(filter.isHidden('Work')).toBe(true);
  });

  it('leaves nothing behind of a category deleted here, and does not hide "No category" for it', () => {
    const filter = createCategoryFilter();
    filter.setHidden('Work', true);
    filter.renamed('Work', '');
    expect(filter.count).toBe(0);
    expect(filter.isHidden('')).toBe(false);
  });

  it('drops a category that has gone from the list, and keeps "No category"', () => {
    const filter = createCategoryFilter();
    filter.setHidden('Work', true);
    filter.setHidden('', true);
    filter.prune([categories[1]]);
    expect(filter.count).toBe(1);
    // It does not come back hidden if the name is used again.
    expect(filter.isHidden('Work')).toBe(false);
    expect(filter.isHidden('')).toBe(true);
  });

  it('shows the category of a saved event again', () => {
    const filter = createCategoryFilter();
    filter.setHidden('Work', true);
    filter.setHidden('Home', true);
    filter.reveal(' work', categories);
    expect(filter.isHidden('Work')).toBe(false);
    expect(filter.isHidden('Home')).toBe(true);
  });

  it.each([undefined, '', '-', 'Typed by hand'])('shows "No category" again for one saved with %j', (name) => {
    const filter = createCategoryFilter();
    filter.setHidden('', true);
    filter.reveal(name, categories);
    expect(filter.count).toBe(0);
  });
});
