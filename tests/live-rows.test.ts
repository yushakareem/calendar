// What the calendar shows of a store over time, with the sheet store and script behind it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventRow } from '../src/core/events';
import { type SyncState, createLiveRows } from '../src/live-rows';
import { openSheet } from './sheet-server';

const row = { id: 'lunch-0001', start_date: '2027-01-03', title: 'Test: lunch' };
const work = { name: 'Work', color: 'blue' };
const MINUTE = 60_000;
const START = Date.UTC(2027, 0, 1, 12);

beforeEach(() => void vi.useFakeTimers({ now: START }));
afterEach(() => void vi.useRealTimers());

const settle = () => vi.advanceTimersByTimeAsync(0);
const titles = (rows: readonly EventRow[]) => rows.map((r) => r.title);

function setUp({ mayRefresh = (): boolean => true } = {}) {
  const sheet = openSheet([row], { categories: [work] });
  const shown: string[][] = [];
  const states: SyncState[] = [];
  const page = { hidden: false, listeners: new Set<() => void>() };
  const lists: string[][] = [];
  const live = createLiveRows({
    store: sheet.store,
    onRows: (rows, categories) => {
      shown.push(titles(rows) as string[]);
      lists.push([...categories.map((c) => c.name), ...rows.map((r) => r.category ?? '')]);
    },
    onState: (state) => states.push(state),
    page: {
      visible: () => !page.hidden,
      watch: (listener) => (page.listeners.add(listener), () => void page.listeners.delete(listener)),
    },
    mayRefresh,
  });
  const turn = async (hidden: boolean) => {
    page.hidden = hidden;
    page.listeners.forEach((listener) => listener());
    await settle();
  };
  /** A change made by someone else. */
  const elsewhere = (title: string) => sheet.app.send({ op: 'add', event: { start_date: '2027-01-04', title } });
  /** Holds back the next reply until the returned function is called. */
  const hold = () => {
    let release!: () => void;
    sheet.next({ until: new Promise<void>((resolve) => (release = resolve)) });
    return async () => (release(), await settle());
  };
  return { ...sheet, live, shown, lists, states, page, turn, elsewhere, hold };
}

describe('the first load', () => {
  it('says it is loading, then shows the rows', async () => {
    const { live, shown, states } = setUp();
    live.start();
    expect(states).toEqual([{ status: 'loading' }]);
    await settle();
    expect(states).toEqual([{ status: 'loading' }, { status: 'ready' }]);
    expect(shown).toEqual([['Test: lunch']]);
  });

  it('says why it failed, and can be tried again', async () => {
    const { live, shown, states, next } = setUp();
    next('offline');
    live.start();
    await settle();
    expect(states.at(-1)).toEqual({ status: 'failed', refusal: { reason: 'temporary' } });
    expect(shown).toEqual([]);
    live.retry();
    expect(states.at(-1)).toEqual({ status: 'loading' });
    await settle();
    expect(states.at(-1)).toEqual({ status: 'ready' });
    expect(shown).toEqual([['Test: lunch']]);
  });
});

describe('refreshing', () => {
  it('happens every minute while the page is visible, and on return to it', async () => {
    const { live, requests, turn } = setUp();
    live.start();
    await settle();
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(requests).toHaveLength(3);

    await turn(true);
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(requests).toHaveLength(3);
    await turn(false);
    expect(requests).toHaveLength(4);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(requests).toHaveLength(5);
  });

  it('shows a change made elsewhere, and disturbs nothing when there is none', async () => {
    const { live, shown, states, elsewhere } = setUp();
    live.start();
    await settle();
    await vi.advanceTimersByTimeAsync(3 * MINUTE);
    expect([shown.length, states.length]).toEqual([1, 2]);
    elsewhere('Test: theirs');
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(shown.at(-1)).toEqual(['Test: lunch', 'Test: theirs']);
  });

  it('keeps the rows when it fails, says since when, and recovers by itself', async () => {
    const { live, shown, states, next } = setUp();
    live.start();
    await settle();
    next('offline', 'offline');
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(states.slice(2)).toEqual([{ status: 'failed', refusal: { reason: 'temporary' }, since: START }]);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(states.at(-1)).toEqual({ status: 'ready' });
    expect(shown).toHaveLength(1);
  });

  it('never runs two requests at once, and asks again for a return made meanwhile', async () => {
    const { live, requests, turn, hold } = setUp();
    const release = hold();
    live.start();
    await turn(false);
    await turn(false);
    expect(requests).toHaveLength(1);
    await release();
    expect(requests).toHaveLength(2);
  });

  it('can be refused, so that a lapsed tab asks for nothing', async () => {
    let may = true;
    const { live, requests } = setUp({ mayRefresh: () => may });
    live.start();
    await settle();
    may = false;
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(requests).toHaveLength(1);
  });
});

describe('a change saved here', () => {
  it('is shown at once', async () => {
    const { live, shown, store, next } = setUp();
    live.start();
    await settle();
    const saved = await store.edit(row, { ...row, title: 'Test: mine' });
    next('offline');
    live.apply(saved.ok ? { saved: saved.row } : undefined);
    expect(shown.at(-1)).toEqual(['Test: mine']);
    await settle();
    expect(shown.at(-1)).toEqual(['Test: mine']);

    live.apply({ removed: row });
    expect(shown.at(-1)).toEqual([]);
  });

  it('is not undone by a reply that was already on its way', async () => {
    const { live, shown, store, hold } = setUp();
    live.start();
    await settle();
    const release = hold();
    await vi.advanceTimersByTimeAsync(MINUTE);
    const added = await store.add({ start_date: '2027-01-05', title: 'Test: mine' });
    live.apply(added.ok ? { saved: added.row } : undefined);
    await release();
    expect(shown.slice(1)).toEqual([['Test: lunch', 'Test: mine']]);
  });
});

describe('categories', () => {
  it('arrive with the rows, and changes made elsewhere are shown', async () => {
    const { live, lists, app, requests } = setUp();
    live.start();
    await settle();
    app.send({ op: 'edit_category', previous: work, category: { name: 'Job', color: 'teal' } });
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(lists).toEqual([['Work', ''], ['Job', '']]);
    expect(requests).toHaveLength(2);
  });

  it('changed here are shown at once, on the events too', async () => {
    const { live, lists, store, next } = setUp();
    live.start();
    await settle();
    const [seen] = (await store.list()).rows;
    const saved = await store.edit(seen, { ...seen, category: 'Work' });
    live.apply(saved.ok ? { saved: saved.row } : undefined);
    await settle();
    next('offline', 'offline');
    live.apply({ categories: [{ name: 'Job', color: 'blue' }], renamed: { from: 'work', to: 'Job' } });
    expect(lists.at(-1)).toEqual(['Job', 'Job']);
    live.apply({ categories: [], renamed: { from: 'Job', to: '' } });
    expect(lists.at(-1)).toEqual(['']);
  });

  it('are said to need a newer script when the sheet has an old one', async () => {
    const states: SyncState[] = [];
    const { store } = openSheet([row], { script: new URL('./published-84e865d/Code.gs', import.meta.url) });
    const live = createLiveRows({ store, onRows: () => {}, onState: (state) => states.push(state) });
    live.start();
    await settle();
    expect(states.at(-1)).toEqual({ status: 'ready', outdated: true });
    live.dispose();
  });
});

describe('when disposed of', () => {
  it('stops its timer and listener, and reports nothing that arrives late', async () => {
    const { live, shown, states, page, requests, hold } = setUp();
    const release = hold();
    live.start();
    live.dispose();
    expect(page.listeners.size).toBe(0);
    await release();
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect([requests.length, shown.length, states.length]).toEqual([1, 0, 1]);
  });
});
