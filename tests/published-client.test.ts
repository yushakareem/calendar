// The calendar as published at 84e865d, against the new script: both are live at once
// between the owner updating the script and the new calendar being published. Invented values only.
// published-84e865d/ holds frozen copies of that commit's sheet store and script. Do not edit them.
import { describe, expect, it } from 'vitest';
import { KEY, load } from './sheet-fakes';
import { createSheetStore } from './published-84e865d/sheet-store';

const OLD_HEADER = ['id', 'start_date', 'end_date', 'start_time', 'duration', 'title', 'color'];
const stored = (row: string[]) => row.map((v) => ({ value: v, display: v, format: '@', formula: '' }));
const lunch = { id: 'lunch-0001', start_date: '2027-01-03', end_date: '', start_time: '14:20', duration: '1h', title: 'Test: lunch', color: 'red' };

/** A sheet where the new calendar has since put `lunch` in the category "Work". */
function setUp(category = 'Work') {
  const app = load({
    tabs: {
      Events: [[...OLD_HEADER, 'category'], [...OLD_HEADER.map((n) => (lunch as Record<string, string>)[n]), category]].map(stored),
      Categories: [['name', 'color'], ['Work', 'blue'], ['Home', 'maroon']].map(stored),
    },
  });
  let lost = 0;
  const store = createSheetStore(
    { url: 'https://example.invalid/exec', key: KEY },
    {
      request: async (_, init) => {
        const reply = app.raw(String(init.body)).text;
        if (lost-- > 0) throw new TypeError('Failed to fetch');
        return new Response(reply);
      },
    },
  );
  const categories = () => app.shown().map((row) => row[7]);
  return { app, store, categories, loseReply: () => (lost = 1) };
}

/** What someone else does with the new calendar. */
const recategorise = (app: ReturnType<typeof load>, category: string) =>
  app.send({ op: 'edit', previous: { ...lunch, category: 'Work' }, event: { ...lunch, category } });

describe('the published calendar against the new script', () => {
  it('lists events, without the columns it does not know', async () => {
    const { store } = setUp();
    expect(await store.list()).toEqual([lunch]);
  });

  it('lists a sheet that has neither the tab nor the column yet, and then has both', async () => {
    const app = load({ tabs: { Events: [OLD_HEADER, OLD_HEADER.map((n) => (lunch as Record<string, string>)[n])].map(stored) } });
    const store = createSheetStore({ url: 'u', key: KEY }, { request: async (_, init) => new Response(app.raw(String(init.body)).text) });
    expect(await store.list()).toEqual([lunch]);
    expect(app.tab('Events')![0]).toEqual([...OLD_HEADER, 'category']);
    expect(app.tab('Categories')).toEqual([['name', 'color']]);
  });

  it('adds an event, with no category', async () => {
    const { store, categories } = setUp();
    const { id: _, ...values } = lunch;
    expect(await store.add(values, 'old-add-0001')).toMatchObject({ ok: true, row: { ...values, id: 'old-add-0001' } });
    expect(await store.add(values, 'old-add-0001')).toMatchObject({ ok: true, duplicate: true });
    expect(categories()).toEqual(['Work', '']);
  });

  it('edits an event and leaves its category alone', async () => {
    const { store, categories, app } = setUp();
    const [seen] = await store.list();
    const result = await store.edit(seen, { ...lunch, title: 'Test: late lunch', color: 'green' });
    expect(result).toMatchObject({ ok: true, row: { title: 'Test: late lunch', color: 'green' } });
    expect(categories()).toEqual(['Work']);
    expect(app.shown()[0][6]).toBe('green');
  });

  it('keeps a category given after it listed the event, without a false conflict', async () => {
    const { store, categories, app } = setUp();
    const [seen] = await store.list();
    expect(recategorise(app, 'Home').ok).toBe(true);
    expect(await store.edit(seen, { ...lunch, title: 'Test: late lunch' })).toMatchObject({ ok: true });
    expect(categories()).toEqual(['Home']);
  });

  it('still finds a conflict, and resolves it without losing the category', async () => {
    const { store, categories, app } = setUp();
    const [seen] = await store.list();
    app.sheet.getRange(2, 6).setValue('Test: theirs');
    const first = await store.edit(seen, { ...lunch, title: 'Test: mine' });
    expect(first).toMatchObject({ ok: false, reason: 'conflict', current: { title: 'Test: theirs' } });
    expect(await store.delete(seen)).toMatchObject({ ok: false, reason: 'conflict' });
    if (first.ok || first.reason !== 'conflict') return;
    expect(await store.edit(first.current, { ...lunch, title: 'Test: mine' })).toMatchObject({ ok: true });
    expect(categories()).toEqual(['Work']);
  });

  it('counts an edit whose reply was lost as saved when retried', async () => {
    const { store, loseReply } = setUp();
    const [seen] = await store.list();
    loseReply();
    expect(await store.edit(seen, { ...lunch, title: 'Test: mine' })).toMatchObject({ reason: 'temporary' });
    expect(await store.edit(seen, { ...lunch, title: 'Test: mine' })).toMatchObject({ ok: true });
  });

  it('deletes an event', async () => {
    const { store, app } = setUp();
    const [seen] = await store.list();
    expect(await store.delete(seen)).toEqual({ ok: true });
    expect(await store.delete(seen)).toEqual({ ok: false, reason: 'not_found' });
    expect(app.shown().flat().join('')).toBe('');
  });
});
