import { describe, expect, it } from 'vitest';
import { dateCell, HEADER, KEY, load, timeCell } from './sheet-fakes';

const lunch = ['lunch-0001', '2027-01-03', '', '14:20', '1h 30m', 'Lunch', 'blue', ''];
const text = (row: string[]) => Object.fromEntries(HEADER.map((name, i) => [name, row[i]]));
/** A sheet row as the script itself stores it: every value plain text. */
const stored = (row: string[]) => row.map((v) => ({ value: v, display: v, format: '@', formula: '' }));

describe('who may ask', () => {
  it('lists events for the right key, as JSON', () => {
    const app = load({ rows: [stored(lunch)] });
    expect(app.send({ op: 'list' })).toEqual({ ok: true, events: [text(lunch)], categories: [] });
    expect(app.raw(JSON.stringify({ key: KEY, op: 'list' })).mimeType).toBe('application/json');
  });

  it.each([
    ['missing', undefined],
    ['wrong', 'nope'],
    ['a prefix of the right one', KEY.slice(0, -1)],
    ['not text', 7],
  ])('refuses every operation when the key is %s', (_, key) => {
    const app = load({ rows: [stored(lunch)] });
    for (const op of ['list', 'add', 'edit', 'delete']) {
      const reply = app.send({ key, op, previous: text(lunch), event: text(lunch) });
      expect(reply).toEqual({ ok: false, error: 'unauthorized' });
    }
    expect(app.writes).toEqual([]);
  });

  it.each([null, ''])('refuses everything when the configured key is %j', (configured) => {
    const app = load({ key: configured, rows: [stored(lunch)] });
    for (const key of [configured, KEY, '']) {
      expect(app.send({ key, op: 'list' })).toEqual({ ok: false, error: 'unauthorized' });
    }
  });

  it('reveals nothing to a GET request', () => {
    expect(load({ rows: [stored(lunch)] }).get()).toEqual({ ok: false, error: 'unauthorized' });
  });
});

/** Lists a sheet holding one row with `value` in `column`, and returns what comes back for it. */
const listed = (column: string, value: unknown) => {
  const row: any[] = stored(['row-id-01', '2027-01-03', '', '', '', 'Lunch', '', '']);
  row[HEADER.indexOf(column)] = typeof value === 'string' ? stored([value])[0] : value;
  return load({ rows: [row] }).send({ op: 'list' }).events[0][column];
};

describe('listing', () => {
  it('finds columns by their header name, in any order and among other columns', () => {
    const app = load({
      tabs: {
        Events: [
          ['Title', 'notes', ' color ', 'Start Date', 'duration', 'ID', 'start_time', 'end_date', 'Category'],
          ['Lunch', 'bring cake', 'blue', '2027-01-03', '1h 30m', 'lunch-0001', '14:20', '', ''],
        ].map(stored),
      },
    });
    expect(app.send({ op: 'list' }).events).toEqual([text(lunch)]);
  });

  it('reads the "Events" tab, or the first tab when there is none', () => {
    const events = [HEADER, lunch].map(stored);
    const other = [['shopping']].map(stored);
    expect(load({ tabs: { Other: other, Events: events } }).send({ op: 'list' }).events).toEqual([text(lunch)]);
    expect(load({ tabs: { Sheet1: events, Other: other } }).send({ op: 'list' }).events).toEqual([text(lunch)]);
  });

  it('names the columns that are missing, and writes nothing', () => {
    const app = load({ tabs: { Events: [['title', 'start_date'], ['Lunch', '2027-01-03']].map(stored) } });
    expect(app.send({ op: 'list' })).toEqual({
      ok: false,
      error: 'missing_columns',
      columns: ['id', 'end_date', 'start_time', 'duration', 'color'],
    });
    expect(app.writes).toEqual([]);
  });

  it.each([
    ['start_date', dateCell('2027-01-03', '3/1/2027'), '2027-01-03'],
    ['end_date', dateCell('2028-02-29', '29 Feb'), '2028-02-29'],
    ['start_date', '2027-1-3', '2027-01-03'],
    ['start_date', '2027/01/03', '2027-01-03'],
    ['start_date', '3 January 2027', '2027-01-03'],
    ['start_date', 'Jan 3, 2027', '2027-01-03'],
    ['start_time', timeCell('2:20:00 PM'), '14:20'],
    ['start_time', timeCell('12:05 AM'), '00:05'],
    ['start_time', '9:00', '09:00'],
    ['start_time', '2 pm', '14:00'],
    ['duration', timeCell('1:30:00'), '1h 30m'],
    ['duration', timeCell('25:00:00'), '25h'],
    ['duration', '1 hr 30 mins', '1h 30m'],
    ['duration', '45 minutes', '45m'],
    ['duration', '-', ''],
    ['end_date', ' - ', ''],
    ['title', '  Lunch  ', 'Lunch'],
    ['title', '-', '-'],
    ['title', stored(['=1+1'])[0], '=1+1'],
  ])('returns %s %o in the standard form %j', (column, value, expected) => {
    expect(listed(column, value)).toBe(expected);
  });

  it.each([
    ['start_date', '01/03/2027'],
    ['start_date', '2027-02-30'],
    ['start_date', 'next Friday'],
    ['start_time', '14.20'],
    ['start_time', '25:00'],
    ['start_time', '14:20:30'],
    ['duration', '1:30'],
    ['duration', 'a while'],
  ])('leaves an unreadable %s %j unchanged', (column, value) => {
    expect(listed(column, value)).toBe(value);
  });

  it.each([
    ['a date with a time of day', 'start_date', dateCell('2027-01-03', '3 Jan 9pm', '21:00')],
    ['a time where a date belongs', 'start_date', timeCell('14:20')],
    ['a date where a time belongs', 'start_time', dateCell('2027-01-03', '03/01/2027')],
    ['a date where the title belongs', 'title', dateCell('2027-01-03', '3 January')],
  ])('shows %s as the sheet displays it', (_, column, value) => {
    expect(listed(column, value)).toBe(value.display);
  });

  it('skips completely empty rows', () => {
    const blank = ['', '', '', '', '', '', '', ''];
    const app = load({ rows: [stored(blank), stored(lunch), stored(['', ' ', '', '', '', '', ''])] });
    expect(app.send({ op: 'list' }).events).toEqual([text(lunch)]);
    expect(app.writes).toEqual([]);
  });
});

describe('ids', () => {
  const unnamed = (title: string, id = '') => [id, '2027-01-03', '', '', '', title, '', ''];
  const ids = (app: ReturnType<typeof load>) => app.send({ op: 'list' }).events.map((e: { id: string }) => e.id);

  it('takes no lock and writes nothing when every row has its own id', () => {
    const app = load({ rows: [stored(lunch)] });
    app.lock.unavailable = true;
    expect(ids(app)).toEqual(['lunch-0001']);
    expect(app.lock.taken).toBe(0);
    expect(app.writes).toEqual([]);
  });

  it('gives an id to rows without one, under the lock, and stores it', () => {
    const app = load({ rows: [unnamed('Typed by hand'), stored(lunch), unnamed('Another', '-')] });
    expect(ids(app)).toEqual(['generated-1', 'lunch-0001', 'generated-2']);
    expect(app.shown().map((row) => row[0])).toEqual(['generated-1', 'lunch-0001', 'generated-2']);
    expect(app.writes.every((w) => w.locked)).toBe(true);
    expect(app.lock.held).toBe(false);
    expect(ids(app)).toEqual(['generated-1', 'lunch-0001', 'generated-2']);
    expect(app.lock.taken).toBe(1);
  });

  it('gives a copied row a new id and leaves the first one alone', () => {
    const app = load({ rows: [stored(lunch), stored(lunch), stored(lunch)] });
    expect(ids(app)).toEqual(['lunch-0001', 'generated-1', 'generated-2']);
    expect(app.shown().map((row) => row[0])).toEqual(['lunch-0001', 'generated-1', 'generated-2']);
  });

  it('does not overwrite an id given while it waited for the lock', () => {
    const app = load({ rows: [unnamed('Typed by hand')] });
    app.whileWaiting(() => app.sheet.getRange(2, 1).setValue('other-request-id'));
    expect(ids(app)).toEqual(['other-request-id']);
    expect(app.shown()[0][0]).toBe('other-request-id');
  });

  it('answers "busy" when ids are needed and the lock cannot be had', () => {
    const app = load({ rows: [unnamed('Typed by hand')] });
    app.lock.unavailable = true;
    expect(app.send({ op: 'list' })).toEqual({ ok: false, error: 'busy' });
    expect(app.writes).toEqual([]);
  });
});

const { id: _, ...newEvent } = text(lunch);

describe('adding', () => {
  it('appends a row of plain text and returns the event with a new id', () => {
    const app = load({ rows: [stored(lunch)] });
    const event = { start_date: '2027-03-04', end_date: '', start_time: '09:00', duration: '45m', title: 'Dentist' };
    const reply = app.send({ op: 'add', event });
    expect(reply).toEqual({ ok: true, event: { ...event, id: 'generated-1', color: '', category: '' } });
    expect(app.cells()[2]).toEqual(stored(['generated-1', '2027-03-04', '', '09:00', '45m', 'Dentist', '', '']));
    expect(app.writes.every((w) => w.locked)).toBe(true);
    expect(app.send({ op: 'list' }).events[1]).toEqual(reply.event);
  });

  it.each(['=1+1', "'quoted'", '+1+1', '007', 'TRUE', '2027-01-03'])('stores the title %j exactly, as text', (title) => {
    const app = load();
    expect(app.send({ op: 'add', event: { ...newEvent, title } }).event.title).toBe(title);
    expect(app.cells()[1][5]).toEqual(stored([title])[0]);
    expect(app.send({ op: 'list' }).events[0].title).toBe(title);
  });

  it('adds only once when the same id is sent again, and returns what the sheet holds', () => {
    const app = load();
    const event = { ...newEvent, id: 'client-made-id-1' };
    expect(app.send({ op: 'add', event })).toEqual({ ok: true, event });
    expect(app.send({ op: 'add', event })).toEqual({ ok: true, event, duplicate: true });
    expect(app.shown()).toHaveLength(1);
    app.sheet.getRange(2, 6).setValue('Renamed since');
    expect(app.send({ op: 'add', event }).event.title).toBe('Renamed since');
  });

  it('keeps the other columns of the sheet as they were', () => {
    const app = load({ tabs: { Events: [stored(['notes', ...HEADER])] } });
    app.send({ op: 'add', event: newEvent });
    expect(app.shown()).toEqual([['', 'generated-1', '2027-01-03', '', '14:20', '1h 30m', 'Lunch', 'blue', '']]);
  });

  it('makes room when the sheet has no empty row left', () => {
    const app = load({ rows: [stored(lunch)], maxRows: 2 });
    expect(app.send({ op: 'add', event: newEvent }).ok).toBe(true);
    expect(app.shown()).toHaveLength(2);
  });

  it('answers "busy" without writing when the lock cannot be had', () => {
    const app = load();
    app.lock.unavailable = true;
    expect(app.send({ op: 'add', event: newEvent })).toEqual({ ok: false, error: 'busy' });
    expect(app.writes).toEqual([]);
  });
});

describe('editing and deleting', () => {
  const dinner = ['dinner-001', '2027-01-04', '', '19:00', '', 'Dinner', '', ''];
  const sheet = () => load({ rows: [stored(lunch), stored(dinner)] });
  const changed = { ...newEvent, title: 'Long lunch', duration: '2h' };

  it('rewrites the row the user edited and no other', () => {
    const app = sheet();
    const reply = app.send({ op: 'edit', previous: text(lunch), event: changed });
    expect(reply).toEqual({ ok: true, event: { ...changed, id: 'lunch-0001' } });
    expect(app.shown()).toEqual([['lunch-0001', '2027-01-03', '', '14:20', '2h', 'Long lunch', 'blue', ''], dinner]);
    expect(app.writes.every((w) => w.locked)).toBe(true);
  });

  it('turns typed dates and times into plain text when the row is edited', () => {
    const app = load({
      rows: [['lunch-0001', dateCell('2027-01-03', '3/1/2027'), '', timeCell('14:20:00'), '1 hr 30 mins', 'Lunch ', 'blue', stored([''])[0]]],
    });
    const [seen] = app.send({ op: 'list' }).events;
    expect(app.send({ op: 'edit', previous: seen, event: newEvent }).ok).toBe(true);
    expect(app.cells()[1]).toEqual(stored(lunch));
  });

  it('deletes the row', () => {
    const app = sheet();
    expect(app.send({ op: 'delete', previous: text(lunch) })).toEqual({ ok: true });
    expect(app.shown()).toEqual([dinner]);
    expect(app.writes.every((w) => w.locked)).toBe(true);
  });

  it('deletes the only event of a sheet that has no spare rows', () => {
    const app = load({ rows: [stored(lunch)], maxRows: 2 });
    expect(app.send({ op: 'delete', previous: text(lunch) })).toEqual({ ok: true });
    expect(app.shown().flat().join('')).toBe('');
  });

  it('does not treat a difference of formatting alone as a change', () => {
    const app = sheet();
    const previous = { ...text(lunch), start_date: '3 January 2027', duration: '1 hr 30 mins', end_date: '-', title: ' Lunch' };
    expect(app.send({ op: 'delete', previous })).toEqual({ ok: true });
  });

  it('accepts a row as it was listed even when what the sheet shows looks like another format', () => {
    // A date with a hidden time of day, displayed as a long date.
    const app = load({ rows: [['lunch-0001', dateCell('2027-01-03', '3 January 2027', '21:00'), '', '', '', 'Lunch', '']] });
    const [seen] = app.send({ op: 'list' }).events;
    expect(app.send({ op: 'delete', previous: seen })).toEqual({ ok: true });
  });

  it.each(['edit', 'delete'])('refuses to %s a row changed since it was seen, and returns it', (op) => {
    const app = sheet();
    app.sheet.getRange(2, 6).setValue('Lunch moved');
    const before = app.shown();
    expect(app.send({ op, previous: text(lunch), event: changed })).toEqual({
      ok: false,
      error: 'conflict',
      event: { ...text(lunch), title: 'Lunch moved' },
    });
    expect(app.shown()).toEqual(before);
  });

  it.each(['edit', 'delete'])('refuses to %s an event that no longer exists', (op) => {
    const app = load({ rows: [stored(dinner)] });
    expect(app.send({ op, previous: text(lunch), event: changed })).toEqual({ ok: false, error: 'not_found' });
    expect(app.shown()).toEqual([dinner]);
  });

  it('changes the matching row when an id has been copied since it was seen', () => {
    const copy = ['lunch-0001', '2027-05-05', '', '', '', 'Copied then changed', '', ''];
    const app = load({ rows: [stored(copy), stored(lunch)] });
    expect(app.send({ op: 'delete', previous: text(lunch) })).toEqual({ ok: true });
    expect(app.shown()).toEqual([copy]);
  });

  it.each(['edit', 'delete'])('answers "busy" to %s without writing when the lock cannot be had', (op) => {
    const app = sheet();
    app.lock.unavailable = true;
    expect(app.send({ op, previous: text(lunch), event: changed })).toEqual({ ok: false, error: 'busy' });
    expect(app.writes).toEqual([]);
  });
});

describe('bad requests', () => {
  it.each([
    ['is not JSON', '{'],
    ['is JSON but not an object', '[1]'],
    ['is null', 'null'],
    ['is enormous', JSON.stringify({ key: KEY, op: 'list', padding: 'x'.repeat(500_000) })],
  ])('refuses a body that %s', (_, body) => {
    expect(JSON.parse(load().raw(body).text)).toEqual({ ok: false, error: 'invalid_request' });
  });

  it.each([
    ['an unknown operation', { op: 'clear' }],
    ['no event to add', { op: 'add' }],
    ['a list for an event', { op: 'add', event: [] }],
    ['a column that does not exist', { op: 'add', event: { ...newEvent, owner: 'me' } }],
    ['a number for text', { op: 'add', event: { ...newEvent, title: 5 } }],
    ['a title that is too long', { op: 'add', event: { ...newEvent, title: 'x'.repeat(501) } }],
    ['a value that is too long', { op: 'add', event: { ...newEvent, duration: 'x'.repeat(51) } }],
    ['an event with nothing in it', { op: 'add', event: { title: ' ', start_date: '-' } }],
    ['an id that is too short', { op: 'add', event: { ...newEvent, id: 'abc' } }],
    ['an id with unexpected characters', { op: 'add', event: { ...newEvent, id: '=1+1=1+1' } }],
    ['no earlier version', { op: 'edit', event: newEvent }],
    ['an earlier version with no id', { op: 'delete', previous: newEvent }],
    ['an edit that changes the id', { op: 'edit', previous: text(lunch), event: { ...newEvent, id: 'another-id-1' } }],
    ['an edit that empties the event', { op: 'edit', previous: text(lunch), event: {} }],
  ])('refuses %s, without writing', (_, request) => {
    const app = load({ rows: [stored(lunch)] });
    expect(app.send(request)).toEqual({ ok: false, error: 'invalid_request' });
    expect(app.writes).toEqual([]);
  });

  it('accepts a title of 500 characters', () => {
    expect(load().send({ op: 'add', event: { ...newEvent, title: 'x'.repeat(500) } }).ok).toBe(true);
  });

  it('keeps internal error text and the key out of replies and logs', () => {
    const app = load({ rows: [stored(lunch)] });
    app.failWith(new Error('internal detail'));
    expect(app.send({ op: 'list' })).toEqual({ ok: false, error: 'server_error' });
    expect(app.send({ op: 'delete', previous: text(lunch) })).toEqual({ ok: false, error: 'server_error' });
    expect(app.lock.held).toBe(false);
    expect(app.log.join('\n')).not.toContain(KEY);
  });
});
