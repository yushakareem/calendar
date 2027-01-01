import { describe, expect, it } from 'vitest';
import { type EventRow, readRows } from '../src/core/events';
import { sampleRows } from '../src/core/sample-events';
import { type MonthShape, buildScene, hitTest } from '../src/core/scene';
import type { Rect } from '../src/core/view';

const today = { year: 2027, month: 3, day: 10 };

// Pixels per world unit: a cell is 32 by 28 units.
const YEAR = 0.8;
const MONTH = 3;
const WEEK = 6.5;

const rows = (...list: [start: string, title: string, more?: EventRow][]): EventRow[] =>
  list.map(([start_date, title, more], i) => ({ ...more, id: `e${i + 1}`, start_date, title }));

const arrangement = { monthsPerRow: 3, cellHeight: 28 } as const;

function show(list: EventRow[], scale: number) {
  const { events } = readRows(list);
  const sceneOf = (year: number) => buildScene({ year, arrangement, today, view: { x: 0, y: 0, scale }, events });
  const scene = sceneOf(2027);
  const month = (year: number, m: number) => sceneOf(year).months.find((s) => s.month === m)!;
  return { scene, month };
}

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width - 0.01 && b.x < a.x + a.width - 0.01 && a.y < b.y + b.height - 0.01 && b.y < a.y + a.height - 0.01;

/** The event pieces over one of the month's own days, top to bottom. */
function on(month: MonthShape, day: number) {
  const cell = month.days.find((d) => d.inMonth && d.date.day === day)!;
  return month.events.filter((p) => overlaps(p.rect, cell.rect)).sort((a, b) => a.rect.y - b.rect.y);
}

/** Which days of the month a piece covers. */
const covered = (month: MonthShape, rect: Rect) =>
  month.days.filter((d) => overlaps(d.rect, rect)).map((d) => (d.inMonth ? d.date.day : `(${d.date.day})`));

const dentist = rows(['2027-01-12', 'Test: dentist appointment', { start_time: '14:20', duration: '1h 30m' }]);

describe('detail grows with the size on screen', () => {
  const piece = (scale: number, list = dentist) => on(show(list, scale).month(2027, 1), 12)[0];

  it('far out, is a coloured mark in its day', () => {
    expect(piece(YEAR)).toMatchObject({ eventId: 'e1', colour: 'grey' });
    expect(piece(YEAR).title).toBeUndefined();
    expect(piece(YEAR).detail).toBeUndefined();
  });

  it('closer, has its title', () => {
    expect(piece(MONTH).title?.text).toBe('Test: dentist appointment');
    expect(piece(MONTH).detail).toBeUndefined();
  });

  it('closer still, has its time and duration', () => {
    expect(piece(WEEK).title?.text).toBe('Test: dentist appointment');
    expect(piece(WEEK).detail?.text).toBe('14:20 · 1h 30m');
  });

  it('shows the time alone without a duration, and nothing more for an all-day event', () => {
    expect(piece(WEEK, rows(['2027-01-12', 'Test: walk', { start_time: '09:05' }])).detail?.text).toBe('09:05');
    expect(piece(WEEK, rows(['2027-01-12', 'Test: walk'])).detail).toBeUndefined();
  });

  it('changes without jumps, and zooming in never hides an event', () => {
    const list = [
      ...dentist,
      ...rows(['2027-01-12', 'Test: walk'], ['2027-01-12', 'Test: lunch', { start_time: '12:00' }]).map((r, i) => ({
        ...r,
        id: `x${i}`,
      })),
    ];
    let before: ReturnType<typeof on> = [];
    for (let scale = 0.4; scale < 40; scale *= 1.01) {
      const now = on(show(list, scale).month(2027, 1), 12);
      expect(now.length).toBeGreaterThanOrEqual(before.length);
      for (const old of before) {
        const next = now.find((p) => p.eventId === old.eventId)!;
        expect(Math.abs((next.title?.opacity ?? 0) - (old.title?.opacity ?? 0))).toBeLessThan(0.15);
        expect(Math.abs((next.detail?.opacity ?? 0) - (old.detail?.opacity ?? 0))).toBeLessThan(0.25);
        // No piece grows or moves by much more than the zoom step itself.
        expect(Math.abs(next.rect.height - old.rect.height)).toBeLessThan(0.03 * next.rect.height + 1.5);
      }
      before = now;
    }
    expect(before).toHaveLength(3);
  });
});

describe('the date number', () => {
  it.each([YEAR, MONTH, WEEK])('sits in a top corner, clear of the events (scale %s)', (scale) => {
    const month = show(dentist, scale).month(2027, 1);
    const day = month.days.find((d) => d.inMonth && d.date.day === 12)!;
    const { marker, rect, label } = day;
    expect(label).toMatchObject({ x: marker.x, y: marker.y });
    expect(marker.x - marker.radius).toBeGreaterThanOrEqual(rect.x - 0.01);
    expect(marker.y - marker.radius).toBeGreaterThanOrEqual(rect.y - 0.01);
    expect(marker.x).toBeLessThan(rect.x + rect.width / 2);
    expect(marker.y).toBeLessThan(rect.y + rect.height / 2);
    expect(on(month, 12)[0].rect.y).toBeGreaterThanOrEqual(marker.y + marker.radius - 0.01);
  });
});

describe('multi-day events', () => {
  const titles = (month: MonthShape) => month.events.map((p) => [covered(month, p.rect), p.title?.text]);

  it('are continuous bars that break at each week, titled on every row', () => {
    const { month } = show(rows(['2027-03-10', 'Test: painting', { end_date: '2027-03-24' }]), MONTH);
    const march = month(2027, 3);
    expect(titles(march)).toEqual([
      [[10, 11, 12, 13, 14], 'Test: painting'],
      [[15, 16, 17, 18, 19, 20, 21], 'Test: painting'],
      [[22, 23, 24], 'Test: painting'],
    ]);
    expect(march.events.map((p) => [p.continuesBefore, p.continuesAfter])).toEqual([
      [false, true],
      [true, true],
      [true, false],
    ]);
  });

  it('continue in the next month, never over its greyed neighbours', () => {
    const { month } = show(rows(['2027-04-29', 'Test: festival', { end_date: '2027-05-04' }]), MONTH);
    expect(titles(month(2027, 4))).toEqual([[[29, 30], 'Test: festival']]);
    expect(titles(month(2027, 5))).toEqual([
      [[1, 2], 'Test: festival'],
      [[3, 4], 'Test: festival'],
    ]);
  });

  it('are cut off at the ends of the calendar', () => {
    const list = rows(
      ['2026-12-28', 'Test: before', { end_date: '2027-01-02' }],
      ['2028-12-30', 'Test: after', { end_date: '2029-01-04' }],
      ['2030-05-05', 'Test: far off'],
    );
    const { month } = show(list, MONTH);
    const all = [2027, 2028].flatMap((year) => Array.from({ length: 12 }, (_, i) => month(year, i + 1)));
    expect(all.flatMap((m) => m.events)).toHaveLength(2);
    expect(month(2027, 1).events[0]).toMatchObject({ continuesBefore: true, continuesAfter: false });
    expect(covered(month(2027, 1), month(2027, 1).events[0].rect)).toEqual([1, 2]);
    expect(month(2028, 12).events[0]).toMatchObject({ continuesBefore: false, continuesAfter: true });
  });

  it('stack when they overlap, the earlier one on top', () => {
    const list = rows(
      ['2027-03-10', 'Test: guests', { end_date: '2027-03-12' }],
      ['2027-03-08', 'Test: painting', { end_date: '2027-03-11' }],
    );
    const stacked = on(show(list, MONTH).month(2027, 3), 10);
    expect(stacked.map((p) => p.eventId)).toEqual(['e2', 'e1']);
    expect(overlaps(stacked[0].rect, stacked[1].rect)).toBe(false);
  });

  it('leave a free place above them for an all-day event', () => {
    const list = rows(
      ['2027-03-08', 'Test: painting', { end_date: '2027-03-10' }],
      ['2027-03-10', 'Test: guests', { end_date: '2027-03-12' }],
      ['2027-03-11', 'Test: books due'],
    );
    expect(on(show(list, MONTH).month(2027, 3), 11).map((p) => p.eventId)).toEqual(['e3', 'e2']);
  });
});

describe('an event that covers New Year', () => {
  const holiday = rows(['2027-12-29', 'Test: holiday', { end_date: '2028-01-03' }]);

  it('is in both years, cut square where it goes on', () => {
    const { month } = show(holiday, MONTH);
    const december = month(2027, 12).events;
    const january = month(2028, 1).events;
    expect(december.map((p) => covered(month(2027, 12), p.rect))).toEqual([[29, 30, 31]]);
    expect(december.map((p) => [p.continuesBefore, p.continuesAfter])).toEqual([[false, true]]);
    expect(january.map((p) => covered(month(2028, 1), p.rect))).toEqual([[1, 2], [3]]);
    expect(january.map((p) => [p.continuesBefore, p.continuesAfter])).toEqual([
      [true, true],
      [true, false],
    ]);
  });

  it('leaves the grey days of the other year in place, without the event', () => {
    const { month } = show(holiday, MONTH);
    const greyed = (year: number, m: number) => month(year, m).days.filter((d) => !d.inMonth).map((d) => d.date.year);
    expect(greyed(2027, 12)).toContain(2028);
    expect(greyed(2028, 1)).toContain(2027);
  });
});

describe('events that pass midnight', () => {
  const late = rows(['2027-12-31', 'Test: fireworks', { start_time: '23:00', duration: '2h' }]);

  it('show their start on the first day and their end on the next', () => {
    const { month } = show(late, WEEK);
    const [first] = on(month(2027, 12), 31);
    const [second] = on(month(2028, 1), 1);
    expect(first).toMatchObject({ eventId: 'e1', continuesBefore: false, continuesAfter: true });
    expect(first.detail?.text).toBe('23:00 · 2h');
    expect(second).toMatchObject({ eventId: 'e1', continuesBefore: true, continuesAfter: false });
    expect(second.detail?.text).toBe('until 01:00');
  });

  it('say "all day" on a day they cover completely', () => {
    const { month } = show(rows(['2027-01-04', 'Test: trip', { start_time: '20:00', duration: '30h' }]), WEEK);
    expect([4, 5, 6].map((day) => on(month(2027, 1), day)[0]?.detail?.text)).toEqual([
      '20:00 · 30h',
      'all day',
      'until 02:00',
    ]);
  });

  it('stop at midnight when they end exactly there', () => {
    const { month } = show(rows(['2027-01-04', 'Test: film', { start_time: '22:00', duration: '2h' }]), WEEK);
    expect(on(month(2027, 1), 5)).toEqual([]);
  });
});

describe('within a day', () => {
  it('puts all-day events first, then timed ones by start time', () => {
    const list = rows(
      ['2027-01-12', 'Test: evening', { start_time: '18:00' }],
      ['2027-01-12', 'Test: morning', { start_time: '08:00' }],
      ['2027-01-12', 'Test: all day'],
    );
    expect(on(show(list, MONTH).month(2027, 1), 12).map((p) => p.eventId)).toEqual(['e3', 'e2', 'e1']);
  });
});

describe('crowded days', () => {
  const crowd = rows(
    ['2027-01-11', 'Test: trip', { end_date: '2027-01-13' }],
    ...Array.from({ length: 11 }, (_, i): [string, string, EventRow] => [
      '2027-01-12',
      `Test: visit ${i}`,
      { start_time: `${10 + i}:00` },
    ]),
  );
  const hidden = (month: MonthShape) => month.days.find((d) => d.inMonth && d.date.day === 12)!.hidden;

  it.each([YEAR, MONTH, WEEK])('keep to their cell and count what does not fit (scale %s)', (scale) => {
    const month = show(crowd, scale).month(2027, 1);
    const cell = month.days.find((d) => d.inMonth && d.date.day === 12)!.rect;
    const shown = on(month, 12);
    expect(hidden(month)).toBe(12 - shown.length);
    expect(hidden(month)).toBeGreaterThan(0);
    for (const piece of shown) {
      expect(piece.rect.y + piece.rect.height).toBeLessThanOrEqual(cell.y + cell.height);
    }
    shown.slice(1).forEach((piece, i) => expect(overlaps(piece.rect, shown[i].rect)).toBe(false));
  });

  it('reveal them on zooming in', () => {
    expect(hidden(show(crowd, 30).month(2027, 1))).toBe(0);
  });

  it('count a hidden bar on every day it covers', () => {
    const bars = rows(
      ...Array.from({ length: 6 }, (_, i): [string, string, EventRow] => [
        '2027-01-11',
        `Test: trip ${i}`,
        { end_date: '2027-01-13' },
      ]),
    );
    const month = show(bars, YEAR).month(2027, 1);
    const counts = [11, 12, 13, 14].map((day) => month.days.find((d) => d.inMonth && d.date.day === day)!.hidden);
    // The third row holds "+4 more".
    expect(counts).toEqual([4, 4, 4, 0]);
  });
});

describe('what is under a point', () => {
  it('names the event as well as the day', () => {
    const { scene, month } = show(dentist, MONTH);
    const { rect } = on(month(2027, 1), 12)[0];
    const point = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    expect(hitTest(scene, point)).toEqual({ year: 2027, month: 1, date: { year: 2027, month: 1, day: 12 }, eventId: 'e1' });
    expect(hitTest(scene, { x: rect.x + 2, y: rect.y - 2 })?.eventId).toBeUndefined();
  });
});

describe('the sample events', () => {
  it('all have room once a week fills the screen', () => {
    const { month } = show([...sampleRows], WEEK);
    const all = [2027, 2028].flatMap((year) => Array.from({ length: 12 }, (_, i) => month(year, i + 1)));
    const drawn = new Set(all.flatMap((m) => m.events.map((p) => p.eventId)));
    expect(drawn.size).toBe(sampleRows.length);
  });
});

describe('the colour of a piece', () => {
  const list = rows(['2027-01-12', 'Test: walk', { category: 'Work' }], ['2027-01-13', 'Test: swim']);
  const { events } = readRows(list, [{ name: 'Work', color: 'teal' }]);

  it.each([YEAR, MONTH, WEEK, 12])('is its category colour, or grey, at scale %d', (scale) => {
    const scene = buildScene({ year: 2027, arrangement, today, view: { x: 0, y: 0, scale }, events });
    const pieces = scene.months[0].events;
    expect(new Set(pieces.map((p) => `${p.eventId} ${p.colour}`))).toEqual(new Set(['e1 teal', 'e2 grey']));
  });
});
