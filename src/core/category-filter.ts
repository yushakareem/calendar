/**
 * Which categories the user has hidden, and so which events are shown. This is
 * the tab's own view: nothing is stored, and the rows are left as they are. No DOM.
 */
import { type Category, categoryKey, readCategories } from './categories';
import { type CalendarEvent, type EventRow, readRows } from './events';

/** A name of '' stands for "No category". */
export interface CategoryFilter {
  /** How many are hidden. */
  readonly count: number;
  isHidden(name: string): boolean;
  setHidden(name: string, hide: boolean): void;
  showAll(): void;
  /** A category renamed here stays as it was; one deleted here (`to` is '') is forgotten. */
  renamed(from: string, to: string): void;
  /** Forgets what is no longer in the list. */
  prune(categories: readonly Category[]): void;
  /** Shows the category an event with this category cell is in. */
  reveal(cell: string | undefined, categories: readonly Category[]): void;
  /** The events of the rows that are to be shown. */
  events(rows: readonly EventRow[], categories: readonly Category[]): CalendarEvent[];
}

export function createCategoryFilter(): CategoryFilter {
  /** By categoryKey. */
  const hidden = new Set<string>();

  /** The switch each category cell answers to: one not in the list counts as "No category". */
  function switchesOf(categories: readonly Category[]): (cell: string | undefined) => string {
    const listed = new Set(readCategories(categories).list.map((c) => categoryKey(c.name)));
    return (cell) => (listed.has(categoryKey(cell)) ? categoryKey(cell) : '');
  }

  return {
    get count() {
      return hidden.size;
    },
    isHidden: (name) => hidden.has(categoryKey(name)),
    setHidden(name, hide) {
      if (hide) hidden.add(categoryKey(name));
      else hidden.delete(categoryKey(name));
    },
    showAll: () => hidden.clear(),
    renamed(from, to) {
      if (categoryKey(from) && hidden.delete(categoryKey(from)) && categoryKey(to)) hidden.add(categoryKey(to));
    },
    prune(categories) {
      const switchOf = switchesOf(categories);
      for (const key of hidden) if (switchOf(key) !== key) hidden.delete(key);
    },
    reveal(cell, categories) {
      hidden.delete(switchesOf(categories)(cell));
    },
    events(rows, categories) {
      const switchOf = switchesOf(categories);
      return readRows(
        rows.filter((row) => !hidden.has(switchOf(row.category))),
        categories,
      ).events;
    },
  };
}
