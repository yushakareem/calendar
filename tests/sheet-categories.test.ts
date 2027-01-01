// The script's categories: the tab, the column, and the requests about them. Invented values only.
import { describe, expect, it } from 'vitest';
import { HEADER, KEY, load } from './sheet-fakes';

const stored = (row: string[]) => row.map((v) => ({ value: v, display: v, format: '@', formula: '' }));
const OLD_HEADER = HEADER.slice(0, 7);
const event = (id: string, category: string, color = '') => [id, '2027-01-03', '', '', '', `Test: ${id}`, color, category];
const work = { name: 'Work', color: 'blue' };
const home = { name: 'Home', color: 'maroon' };

function sheet(events: string[][] = [], categories: string[][] = [['Work', 'blue'], ['Home', 'maroon']]) {
  return load({
    tabs: {
      Events: [HEADER, ...events].map(stored),
      Categories: [['name', 'color'], ...categories].map(stored),
    },
  });
}
const used = (app: ReturnType<typeof load>) => app.shown().map((row) => row[7]);

describe('setting up', () => {
  const plain = () =>
    load({
      tabs: {
        Events: [[...OLD_HEADER, 'notes'], ['a-000001', '2027-01-03', '', '', '', 'Test: walk', 'red', 'bring a hat']].map(stored),
        Other: [['shopping']].map(stored),
      },
    });

  it('creates the tab and the column when they are missing, as plain text, under the lock', () => {
    const app = plain();
    const reply = app.send({ op: 'list' });
    expect(reply.categories).toEqual([]);
    expect(reply.events).toMatchObject([{ id: 'a-000001', color: 'red', category: '' }]);
    expect(app.tab('Events')).toEqual([
      [...OLD_HEADER, 'notes', 'category'],
      ['a-000001', '2027-01-03', '', '', '', 'Test: walk', 'red', 'bring a hat', ''],
    ]);
    expect(app.tab('Categories')).toEqual([['name', 'color']]);
    expect(app.tabs.map((t) => t.getName())).toEqual(['Events', 'Other', 'Categories']);
    expect(app.tab('Other')).toEqual([['shopping']]);
    expect(app.cells()[1][8].format).toBe('@');
    expect(app.writes.length).toBeGreaterThan(0);
    expect(app.writes.every((w) => w.locked)).toBe(true);
    expect(app.lock.held).toBe(false);
  });

  it('does it once, and then lists without the lock or a write', () => {
    const app = plain();
    app.send({ op: 'list' });
    const [taken, writes] = [app.lock.taken, app.writes.length];
    app.send({ op: 'list' });
    expect([app.lock.taken, app.writes.length]).toEqual([taken, writes]);
  });

  it('adds a column when the sheet has no spare one', () => {
    const app = load({ tabs: { Events: [OLD_HEADER].map(stored) }, maxColumns: 7 });
    expect(app.send({ op: 'list' }).ok).toBe(true);
    expect(app.tab('Events')![0]).toEqual([...OLD_HEADER, 'category']);
  });

  it('keeps the events in the first tab when none is named "Events"', () => {
    const app = load({ tabs: { Sheet1: [OLD_HEADER].map(stored) } });
    app.send({ op: 'list' });
    expect(app.tabs.map((t) => t.getName())).toEqual(['Sheet1', 'Categories']);
    expect(app.send({ op: 'list' }).ok).toBe(true);
  });

  it('changes nothing for a wrong key, or when columns are missing', () => {
    const app = plain();
    app.send({ key: 'nope', op: 'list' });
    const short = load({ tabs: { Events: [['title']].map(stored) } });
    expect(short.send({ op: 'list' }).error).toBe('missing_columns');
    expect([app.writes, short.writes]).toEqual([[], []]);
  });
});

describe('listing', () => {
  it('brings the categories with the events, leaving out rows without a name', () => {
    const app = sheet([event('a-000001', 'Work')], [[' Work ', 'blue'], ['', 'red'], ['Garden', '']]);
    expect(app.send({ op: 'list' })).toMatchObject({
      events: [{ category: 'Work' }],
      categories: [work, { name: 'Garden', color: '' }],
    });
  });
});

describe('an event and its category', () => {
  const walk = { start_date: '2027-01-03', title: 'Test: walk' };
  const seen = (category: string) => ({ id: 'a-000001', start_date: '2027-01-03', title: 'Test: a-000001', category });
  const values = (category: string, title = 'Test: new') => ({ start_date: '2027-01-03', title, category });
  const edit = (app: ReturnType<typeof load>, from: string, to: string) =>
    app.send({ op: 'edit', previous: seen(from), event: values(to) });

  it('is added in the category as the list spells it', () => {
    const app = sheet();
    expect(app.send({ op: 'add', event: { ...walk, category: ' work ' } }).event.category).toBe('Work');
    expect(used(app)).toEqual(['Work']);
  });

  it('is not added or moved to a category that is not in the list', () => {
    const app = sheet([event('a-000001', 'Work')]);
    const refused = { ok: false, error: 'unknown_category' };
    expect(app.send({ op: 'add', event: { ...walk, category: 'Gone' } })).toEqual(refused);
    expect(edit(app, 'Work', 'Gone')).toEqual(refused);
    expect(app.writes).toEqual([]);
  });

  it('keeps a category that is not in the list when it is not the thing changed', () => {
    const app = sheet([event('a-000001', 'Typed by hand')]);
    expect(edit(app, 'Typed by hand', 'Typed by hand')).toMatchObject({ ok: true, event: { category: 'Typed by hand' } });
    expect(used(app)).toEqual(['Typed by hand']);
  });

  it('keeps its renamed category when edited by someone who saw the old name', () => {
    const app = sheet([event('a-000001', 'Job')], [['Job', 'blue']]);
    expect(edit(app, 'Work', 'Work')).toMatchObject({ ok: true, event: { category: 'Job', title: 'Test: new' } });
  });

  it('keeps a category someone else gave it, when the edit does not change the category', () => {
    const app = sheet([event('a-000001', 'Home')]);
    expect(edit(app, 'Work', 'Work')).toMatchObject({ ok: true, event: { category: 'Home' } });
  });

  it('is a conflict when both have chosen different categories', () => {
    const app = sheet([event('a-000001', 'Home')], [['Work', 'blue'], ['Home', 'maroon'], ['Sport', 'teal']]);
    expect(edit(app, 'Work', 'Sport')).toMatchObject({ error: 'conflict', event: { category: 'Home' } });
    expect(used(app)).toEqual(['Home']);
    expect(app.send({ op: 'delete', previous: seen('Work') })).toMatchObject({ error: 'conflict' });
  });

  it('takes a new choice over a category that has only been renamed or deleted', () => {
    for (const now of ['Job', '']) {
      const app = sheet([event('a-000001', now)], [['Job', 'blue'], ['Home', 'maroon']]);
      expect(edit(app, 'Work', 'Home')).toMatchObject({ ok: true, event: { category: 'Home' } });
    }
  });

  it('can be cleared, and deleted after a rename', () => {
    const app = sheet([event('a-000001', 'Job')], [['Job', 'blue']]);
    expect(app.send({ op: 'delete', previous: seen('Work') })).toEqual({ ok: true });
    const other = sheet([event('a-000001', 'Work')]);
    expect(edit(other, 'Work', '')).toMatchObject({ ok: true, event: { category: '' } });
  });

  it('keeps its former colour through an edit that says nothing of colour', () => {
    const app = sheet([event('a-000001', '', 'red')]);
    expect(edit(app, '', 'Home')).toMatchObject({ ok: true, event: { color: 'red', category: 'Home' } });
    expect(app.shown()[0][6]).toBe('red');
  });
});

describe('adding a category', () => {
  const add = (app: ReturnType<typeof load>, name: string, color = 'teal') =>
    app.send({ op: 'add_category', category: { name, color } });

  it('appends it and returns the list', () => {
    const app = sheet();
    expect(add(app, ' Sport ')).toEqual({ ok: true, categories: [work, home, { name: 'Sport', color: 'teal' }] });
    expect(app.writes.every((w) => w.locked)).toBe(true);
  });

  it.each(['=1+1', "'quoted'", '+1', '007'])('stores the name %j exactly, as text, and uses it for events', (name) => {
    const app = sheet([event('a-000001', '')]);
    expect(add(app, name).categories.at(-1).name).toBe(name);
    const previous = { id: 'a-000001', start_date: '2027-01-03', title: 'Test: a-000001', category: '' };
    app.send({ op: 'edit', previous, event: { ...previous, category: name } });
    expect(app.send({ op: 'list' }).events[0].category).toBe(name);
    expect(app.cells()[1][7].formula).toBe('');
    app.send({ op: 'edit_category', previous: { name, color: 'teal' }, category: { name: `${name}!`, color: 'teal' } });
    expect(app.send({ op: 'list' }).events[0].category).toBe(`${name}!`);
  });

  it('refuses a name already used, whatever its capitals, unless it is the very same', () => {
    const app = sheet();
    expect(add(app, 'WORK')).toMatchObject({ ok: false, error: 'name_taken' });
    expect(add(app, 'Work', 'blue')).toEqual({ ok: true, duplicate: true, categories: [work, home] });
    expect(app.writes).toEqual([]);
  });

  it('allows 30 categories and no more', () => {
    const app = sheet([], Array.from({ length: 30 }, (_, i) => [`Number ${i}`, 'blue']));
    expect(add(app, 'One more')).toMatchObject({ ok: false, error: 'too_many' });
  });

  it.each([
    ['no name', ''],
    ['a dash, which means empty', '-'],
    ['a name that is too long', 'x'.repeat(41)],
    ['a line break', 'two\nlines'],
  ])('refuses %s', (_, name) => {
    const app = sheet();
    expect(add(app, name)).toEqual({ ok: false, error: 'invalid_request' });
    expect(app.writes).toEqual([]);
  });

  it('is refused without the key, and answers "busy" without the lock', () => {
    const app = sheet();
    expect(add(app, 'Sport').ok).toBe(true);
    expect(app.send({ key: 'nope', op: 'add_category', category: work })).toEqual({ ok: false, error: 'unauthorized' });
    app.lock.unavailable = true;
    expect(add(app, 'Garden')).toEqual({ ok: false, error: 'busy' });
    expect(KEY).toBeTruthy();
  });
});

describe('editing a category', () => {
  const edit = (app: ReturnType<typeof load>, previous: object, category: object) =>
    app.send({ op: 'edit_category', previous, category });
  const events = [event('a-000001', 'Work'), event('b-000001', 'Home'), event('c-000001', ' work '), event('d-000001', '')];

  it('renames it and its events, with one write for all the events', () => {
    const app = sheet(events);
    const reply = edit(app, work, { name: 'Job', color: 'navy' });
    expect(reply).toEqual({ ok: true, categories: [{ name: 'Job', color: 'navy' }, home] });
    expect(used(app)).toEqual(['Job', 'Home', 'Job', '']);
    expect(app.rangeListWrites()).toBe(1);
    expect(app.writes.every((w) => w.locked)).toBe(true);
  });

  it('recolours without touching an event', () => {
    const app = sheet(events);
    expect(edit(app, work, { name: 'Work', color: 'olive' }).ok).toBe(true);
    expect(app.rangeListWrites()).toBe(0);
  });

  it('respells a name in other capitals', () => {
    const app = sheet(events);
    expect(edit(app, work, { name: 'WORK', color: 'blue' }).ok).toBe(true);
    expect(used(app)).toEqual(['WORK', 'Home', 'WORK', '']);
  });

  it('refuses the name of another category', () => {
    const app = sheet(events);
    expect(edit(app, work, { name: 'home', color: 'blue' })).toMatchObject({ error: 'name_taken' });
    expect(app.writes).toEqual([]);
  });

  it('refuses when the category has changed or gone since it was seen', () => {
    const app = sheet(events);
    const changed = { ok: false, error: 'conflict', category: work, categories: [work, home] };
    expect(edit(app, { name: 'Work', color: 'red' }, { name: 'Job', color: 'navy' })).toEqual(changed);
    expect(app.send({ op: 'delete_category', previous: { name: 'work', color: 'blue' } })).toEqual(changed);
    expect(edit(app, { name: 'Gone', color: 'red' }, work)).toEqual({ ok: false, error: 'not_found', categories: [work, home] });
    expect(app.writes).toEqual([]);
  });

  it('finishes a rename that stopped after the events were written', () => {
    const app = sheet([event('a-000001', 'Job')]);
    expect(edit(app, work, { name: 'Job', color: 'blue' }).ok).toBe(true);
    expect(app.send({ op: 'list' }).categories[0].name).toBe('Job');
  });

  it('can rename or repair a category typed by hand with a long name and no colour', () => {
    const name = 'x'.repeat(60);
    const app = sheet([event('a-000001', name)], [[name, '']]);
    expect(edit(app, { name, color: '' }, { name, color: 'teal' }).ok).toBe(true);
    expect(edit(app, { name, color: 'teal' }, { name: 'Short', color: 'teal' }).ok).toBe(true);
    expect(used(app)).toEqual(['Short']);
  });

  it('leaves events alone while another row still has the old name', () => {
    const app = sheet([event('a-000001', 'Work')], [['Work', 'blue'], ['work', 'red']]);
    expect(edit(app, { name: 'work', color: 'red' }, { name: 'Job', color: 'red' }).ok).toBe(true);
    expect(used(app)).toEqual(['Work']);
  });
});

describe('deleting a category', () => {
  it('leaves its events without a category, and other columns and rows as they were', () => {
    const app = sheet([event('a-000001', 'Work', 'red'), event('b-000001', 'Home')]);
    expect(app.send({ op: 'delete_category', previous: work })).toEqual({ ok: true, categories: [home] });
    expect(app.shown()).toEqual([event('a-000001', '', 'red'), event('b-000001', 'Home')]);
  });

  it('deletes the only row of a tab with no spare rows', () => {
    const app = load({
      tabs: { Events: [HEADER].map(stored), Categories: [['name', 'color'], ['Work', 'blue']].map(stored) },
      maxRows: 2,
    });
    expect(app.send({ op: 'delete_category', previous: work })).toEqual({ ok: true, categories: [] });
  });
});
