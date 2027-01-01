import { describe, expect, it } from 'vitest';
import { type EventRow, readRow, readRows } from '../src/core/events';

const base: EventRow = { id: 'a', start_date: '2027-01-03', title: 'Test: dentist appointment' };
const read = (extra: EventRow) => readRow({ ...base, ...extra });
const event = (extra: EventRow) => {
  const result = read(extra);
  if (!result.ok) throw new Error(result.error);
  return result.event;
};
const error = (extra: EventRow) => {
  const result = read(extra);
  return result.ok ? undefined : result.error;
};

describe('a row that can be understood', () => {
  it('becomes an all-day grey event from a date and a title alone', () => {
    expect(event({})).toEqual({
      id: 'a',
      title: 'Test: dentist appointment',
      start: { year: 2027, month: 1, day: 3 },
      colour: 'grey',
    });
  });

  it('reads the start time and duration', () => {
    expect(event({ start_time: '14:20', duration: '1h 30m' })).toMatchObject({ startTime: 14 * 60 + 20, duration: 90 });
  });

  it.each([
    ['1h 30m', 90],
    ['1 hr 30 mins', 90],
    ['2h', 120],
    ['2 hrs', 120],
    ['45m', 45],
    ['1 min', 1],
    ['90 mins', 90],
    ['25h', 1500],
  ])('accepts the duration %s', (duration, minutes) => {
    expect(event({ start_time: '09:00', duration }).duration).toBe(minutes);
  });

  it.each(['', '  ', '-'])('takes "%s" to mean no value', (none) => {
    const read = event({ end_date: none, start_time: none, duration: none, category: none });
    expect(Object.keys(read).sort()).toEqual(['colour', 'id', 'start', 'title']);
  });

  it('keeps a start time that has no duration', () => {
    expect(event({ start_time: '00:00' })).toMatchObject({ startTime: 0 });
    expect(event({ start_time: '00:00' }).duration).toBeUndefined();
  });

  it('takes an end date, which may equal the start date', () => {
    expect(event({ end_date: '2027-01-09' }).end).toEqual({ year: 2027, month: 1, day: 9 });
    expect(event({ end_date: '2027-01-03' }).end).toEqual({ year: 2027, month: 1, day: 3 });
  });

  it('accepts 29 February in a leap year, and dates outside the calendar', () => {
    expect(event({ start_date: '2028-02-29' }).start.day).toBe(29);
    expect(event({ start_date: '2035-05-01' }).start.year).toBe(2035);
  });
});

describe('a row that cannot be understood', () => {
  it.each<[EventRow, RegExp]>([
    [{ start_date: '' }, /start_date is missing/],
    [{ title: '-' }, /title is missing/],
    [{ start_date: '2027-02-29' }, /start_date "2027-02-29" is not a real date/],
    [{ start_date: '2027-13-01' }, /not a real date/],
    [{ start_date: '3 January 2027' }, /start_date .* 2027-01-03/],
    [{ end_date: '2027-04-31' }, /end_date "2027-04-31" is not a real date/],
    [{ end_date: '2027-01-02' }, /end_date is before start_date/],
    [{ start_time: '24:00' }, /start_time/],
    [{ start_time: '14:60' }, /start_time/],
    [{ start_time: '2pm' }, /start_time/],
    [{ start_time: '09:00', duration: 'an hour' }, /duration/],
    [{ start_time: '09:00', duration: '0m' }, /duration/],
    [{ start_time: '09:00', duration: '1h 60m' }, /duration/],
    [{ start_time: '09:00', duration: '169h' }, /duration/],
    [{ duration: '1h' }, /duration needs a start_time/],
    [{ end_date: '2027-01-09', start_time: '09:00' }, /end_date/],
    [{ end_date: '2027-01-09', duration: '1h' }, /end_date/],
  ])('says why: %j', (extra, message) => {
    expect(error(extra)).toMatch(message);
  });
});

describe('many rows', () => {
  it('keeps the good ones and reports each bad one with its place in the list', () => {
    const { events, errors } = readRows([base, { ...base, id: 'b', start_date: 'soon' }, { ...base, id: 'c' }]);
    expect(events.map((e) => e.id)).toEqual(['a', 'c']);
    expect(errors).toEqual([
      { number: 2, title: 'Test: dentist appointment', message: expect.stringMatching(/start_date/) },
    ]);
  });
});

describe('an event and its category', () => {
  const categories = [
    { name: 'Work', color: 'dark orange' },
    { name: 'Home', color: 'Maroon' },
  ];
  const colours = (rows: EventRow[]) => readRows(rows, categories).events.map((e) => e.colour);

  it('takes the colour of its category, matched whatever the capitals and spaces', () => {
    expect(colours([{ ...base, category: 'Work' }, { ...base, category: ' home ' }])).toEqual(['dark orange', 'maroon']);
  });

  it('is shown grey and reported when the category is not in the list', () => {
    const { events, errors } = readRows([{ ...base, category: 'Garden' }], categories);
    expect(events).toMatchObject([{ colour: 'grey' }]);
    expect(errors).toEqual([
      { number: 1, title: 'Test: dentist appointment', message: 'category "Garden" is not in the list, so it is shown grey' },
    ]);
  });

  it('ignores the former colour column', () => {
    const { events, errors } = readRows([{ ...base, color: 'red' } as EventRow, { ...base, color: 'mauve' } as EventRow], categories);
    expect(events.map((e) => e.colour)).toEqual(['grey', 'grey']);
    expect(errors).toEqual([]);
  });
});
