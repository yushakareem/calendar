/**
 * The store's rows as the calendar shows them: listed again every minute while
 * the page is visible and on return to it, one request at a time. Rows are only
 * reported when they differ. No DOM.
 */
import { type Category, categoryKey } from './core/categories';
import type { EventRow } from './core/events';
import { type EventStore, ListError, type Listing, type Refusal } from './core/store';

export const REFRESH_MS = 60_000;

export type SyncState =
  /** Nothing has been listed yet. */
  | { status: 'loading' }
  /** `outdated` says the sheet script is older than the calendar. */
  | { status: 'ready'; outdated?: true }
  /** `since` is when the rows last arrived; absent if they never have. */
  | { status: 'failed'; refusal: Refusal; since?: number };

/** A change the store has confirmed. */
export type Change =
  | { saved: EventRow }
  | { removed: EventRow }
  /** `renamed` moves the events of one category to another name, or to none (''). */
  | { categories: Category[]; renamed?: { from: string; to: string } };

export interface Page {
  visible(): boolean;
  /** Calls `listener` when the page is hidden or shown again; returns how to stop. */
  watch(listener: () => void): () => void;
}

interface Options {
  store: EventStore;
  onRows(rows: EventRow[], categories: Category[]): void;
  onState(state: SyncState): void;
  /** Without one, rows are listed only when started and after a change. */
  page?: Page;
  /** Asked before each request. */
  mayRefresh?: () => boolean;
}

export interface LiveRows {
  start(): void;
  /** Tries again, showing that it is loading if nothing has arrived yet. */
  retry(): void;
  /**
   * Call after trying to change the store: shows a confirmed change at once and
   * lists again. Without one, the store may still hold something new.
   */
  apply(change?: Change): void;
  /** For good: stops timers and listeners, and reports nothing more. */
  dispose(): void;
}

export function createLiveRows({ store, onRows, onState, page, mayRefresh = () => true }: Options): LiveRows {
  let rows: EventRow[] = [];
  let categories: Category[] = [];
  /** Both as text, to tell whether anything differs; nothing until listed. */
  let shown: string | undefined;
  let state = '';
  let since: number | undefined;
  /** Counts changes made here: a list begun before one may not include it. */
  let generation = 0;
  let loading = false;
  let again = false;
  let disposed = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  let unwatch: (() => void) | undefined;

  function setState(next: SyncState): void {
    const text = JSON.stringify(next);
    if (text === state) return;
    state = text;
    onState(next);
  }

  function show(next: EventRow[], listed = categories): void {
    const text = JSON.stringify([next, listed]);
    if (text === shown) return;
    shown = text;
    rows = next;
    categories = listed;
    onRows(next, listed);
  }

  /** Lists the store, or has the request in progress followed by another. */
  async function load(): Promise<void> {
    if (loading) {
      again = true;
      return;
    }
    loading = true;
    do {
      again = false;
      if (disposed || !mayRefresh()) break;
      const from = generation;
      let listed: Listing | undefined;
      let failure: Refusal = { reason: 'temporary' };
      try {
        listed = await store.list();
      } catch (error) {
        if (error instanceof ListError) failure = error.refusal;
      }
      if (disposed) break;
      // Out of date before it arrived.
      if (from !== generation) again = true;
      else if (listed) {
        since = Date.now();
        show(listed.rows, listed.categories);
        setState({ status: 'ready', ...(listed.outdated ? { outdated: true } : {}) });
      } else setState({ status: 'failed', refusal: failure, ...(since === undefined ? {} : { since }) });
    } while (again);
    loading = false;
  }

  /** Counts the minute only while the page can be seen. */
  function schedule(): void {
    clearInterval(timer);
    if (page?.visible()) timer = setInterval(() => void (loading || load()), REFRESH_MS);
  }

  return {
    start() {
      setState({ status: 'loading' });
      unwatch = page?.watch(() => {
        schedule();
        if (page.visible()) void load();
      });
      schedule();
      void load();
    },
    retry() {
      if (since === undefined) setState({ status: 'loading' });
      void load();
    },
    apply(change) {
      if (disposed) return;
      generation++;
      if (change && shown !== undefined && 'categories' in change) {
        const { renamed } = change;
        const moved = renamed
          ? rows.map((row) => (categoryKey(row.category) === categoryKey(renamed.from) ? { ...row, category: renamed.to } : row))
          : rows;
        show(moved, change.categories);
      } else if (change && shown !== undefined && !('categories' in change)) {
        const row = 'saved' in change ? change.saved : change.removed;
        const at = rows.findIndex((r) => r.id === row.id);
        const next = [...rows];
        if ('removed' in change) {
          if (at >= 0) next.splice(at, 1);
        } else if (at >= 0) next[at] = row;
        else next.push(row);
        show(next);
      }
      void load();
    },
    dispose() {
      disposed = true;
      clearInterval(timer);
      unwatch?.();
    },
  };
}
