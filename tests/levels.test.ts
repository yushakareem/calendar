import { describe, expect, it } from 'vitest';
import { createCamera } from '../src/core/camera';
import type { CalendarDate } from '../src/core/dates';
import { type CalendarEvent, readRows } from '../src/core/events';
import { type Level, addDate, placeShown, stepAfterSaving, tapStep } from '../src/core/levels';
import { buildScene, openingView } from '../src/core/scene';
import type { Viewport } from '../src/core/view';
import { type Row, rows } from './scene-helpers';

const range = { firstYear: 2027, lastYear: 2028 };
const today = { year: 2027, month: 3, day: 10 };
const insets = { top: 56, right: 0, bottom: 60, left: 0 };
/** The window shapes to work in, both arrangements among them. */
const WINDOWS: Viewport[] = [
  { width: 1440, height: 800, insets },
  { width: 1180, height: 820, insets },
  { width: 390, height: 700, insets },
  { width: 844, height: 340, insets },
];

function calendar(viewport: Viewport, events: readonly CalendarEvent[] = []) {
  const camera = createCamera({ range, today, viewport, reducedMotion: () => true });
  const scene = () => {
    const { year, arrangement, view } = camera;
    return buildScene({ year, arrangement, today, view, viewport, events });
  };
  const middle = { x: viewport.width / 2, y: viewport.height / 2 };
  return {
    camera,
    scene,
    zoom: (factor: number) => camera.pinch(middle, middle, factor),
    place: (before?: Level) => placeShown(scene(), camera, before),
  };
}

describe.each(WINDOWS)('the level and place shown ($width x $height)', (viewport) => {
  it('is the year when the whole year is shown', () => {
    expect(calendar(viewport).place()).toMatchObject({ level: 'year', year: 2027 });
  });

  it('is the month after going to one', () => {
    const c = calendar(viewport);
    c.camera.showMonth(8, 0);
    expect(c.place()).toMatchObject({ level: 'month', month: 8 });
  });

  it('holds after free zooming, out to the year and in to the hours', () => {
    const c = calendar(viewport);
    c.camera.showMonth(8, 0);
    c.zoom(1e-6);
    expect(c.place().level).toBe('year');
    c.camera.showMonth(8, 0);
    c.zoom(1e6);
    const place = c.place();
    expect(place.level).toBe('day');
    expect(place.date.month).toBe(8);
    const shown = c.scene().months.flatMap((m) => m.days).find((d) => d.inMonth && d.date.day === place.date.day)!;
    expect(shown.timeline?.opacity).toBe(1);
  });
});

describe('between two levels', () => {
  it('does not change back and forth on a small change of zoom', () => {
    const c = calendar(WINDOWS[0]);
    let level = c.place().level;
    while (level === 'year') {
      c.zoom(1.02);
      level = c.place(level).level;
    }
    // Back a little: still the month that was reached, though afresh it would not be.
    c.zoom(1 / 1.06);
    expect(c.place(level).level).toBe('month');
    expect(c.place().level).toBe('year');
  });
});

const march17 = { year: 2027, month: 3, day: 17 };
const centre = (r: { x: number; y: number; width: number; height: number }) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

describe.each(WINDOWS)('where a tap leads from the year and a month ($width x $height)', (viewport) => {
  const tap = (c: ReturnType<typeof calendar>, point: { x: number; y: number }, level = c.place().level) =>
    tapStep(buildScene({ year: c.camera.year, arrangement: c.camera.arrangement, view: c.camera.view, today, viewport }), c.camera, level, point, { today, range });

  it('goes to the month tapped in the year, whether on a day, a grey day or the title', () => {
    const c = calendar(viewport);
    const month = c.scene().months[4];
    const grey = month.days.find((d) => !d.inMonth)!;
    for (const point of [centre(month.days[10].rect), centre(grey.rect), month.title]) {
      expect(tap(c, point)).toEqual({ kind: 'month', month: 5 });
    }
  });

  it('goes to the day tapped in a month, also over an event or "+N more"', () => {
    const c = calendar(viewport);
    c.camera.showMonth(3, 0);
    const events = readRows(
      Array.from({ length: 12 }, (_, i) => ({ id: `e${i}`, start_date: '2027-03-17', title: `Test: ${i}` })),
    ).events;
    const scene = buildScene({ year: c.camera.year, arrangement: c.camera.arrangement, view: c.camera.view, today, events, viewport });
    const month = scene.months.find((m) => m.month === 3)!;
    const cell = month.days.find((d) => d.inMonth && d.date.day === 17)!.rect;
    const points = [centre(cell), ...month.events.slice(0, 1).map((p) => centre(p.rect)), ...month.more.map((m) => centre(m.rect))];
    expect(points.length).toBeGreaterThan(1);
    for (const point of points) {
      expect(tapStep(scene, c.camera, 'month', point, { today, range })).toEqual({ kind: 'day', date: march17 });
    }
  });

  it('goes to a grey day of a neighbouring month, or the nearest day the calendar has', () => {
    const c = calendar(viewport);
    c.camera.showMonth(3, 0);
    const greyOf = (month: number, date: number) =>
      c.scene().months.find((m) => m.month === month)!.days.find((d) => !d.inMonth && d.date.day === date)!;
    expect(tap(c, centre(greyOf(3, 2).rect))).toEqual({ kind: 'day', date: { year: 2027, month: 4, day: 2 } });
    c.camera.showMonth(1, 0);
    expect(tap(c, centre(greyOf(1, 30).rect))).toEqual({ kind: 'day', date: { year: 2027, month: 1, day: 1 } });
  });

  it('brings a month tapped by its title into place, and from there goes on to today or its first day', () => {
    const c = calendar(viewport);
    c.camera.showMonth(3, 0);
    const title = () => c.scene().months.find((m) => m.month === 3)!.title;
    expect(tap(c, title())).toEqual({ kind: 'day', date: today });
    c.camera.drag(20, 10);
    expect(tap(c, title())).toEqual({ kind: 'month', month: 3 });
    c.camera.showMonth(5, 0);
    const may = c.scene().months.find((m) => m.month === 5)!;
    expect(tap(c, may.weekdays[2])).toEqual({ kind: 'day', date: { year: 2027, month: 5, day: 1 } });
  });

  it('does nothing off the months', () => {
    const c = calendar(viewport);
    expect(tap(c, { x: 1, y: 1 })).toBeUndefined();
  });
});

describe.each(WINDOWS)('going to a day ($width x $height)', (viewport) => {
  const eventsOf = (...list: Row[]) => readRows(rows(...list)).events;
  const open = (date: CalendarDate, events: CalendarEvent[] = []) => {
    const c = calendar(viewport, events);
    c.camera.showDay(date, 0, events);
    const day = c.scene().months.flatMap((m) => m.days).find((d) => d.inMonth && d.date.day === date.day)!;
    return { ...c, day, timeline: day.timeline!, heading: day.heading! };
  };
  /** The hour at the top of what is seen of the hours. */
  const firstHour = ({ timeline }: ReturnType<typeof open>) => (timeline.shownFrom - timeline.top) / timeline.hourHeight;
  const allHoursFit = ({ day }: ReturnType<typeof open>) => day.rect.height <= viewport.height - insets.top;
  /** The day is shown from `hour`, or as near to it as its end allows. */
  const expectFrom = (shown: ReturnType<typeof open>, hour: number) => {
    if (allHoursFit(shown)) return expect(firstHour(shown)).toBeCloseTo(0);
    const end = shown.day.rect.y + shown.day.rect.height;
    if (end > viewport.height - insets.bottom + 0.001) return expect(firstHour(shown)).toBeCloseTo(hour);
    expect(firstHour(shown)).toBeLessThanOrEqual(hour + 0.001);
    expect(firstHour(shown)).toBeGreaterThan(Math.min(hour, 6));
  };

  it('fills the width, with the date below the control', () => {
    const { day, heading, place } = open(march17);
    expect(place()).toMatchObject({ level: 'day', month: 3, date: march17 });
    expect(day.rect.x).toBeLessThanOrEqual(0.001);
    expect(day.rect.x + day.rect.width).toBeGreaterThanOrEqual(viewport.width - 0.001);
    expect(day.rect.x + day.rect.width / 2).toBeCloseTo(viewport.width / 2);
    expect(heading.opacity).toBe(1);
    expect(heading.label.text).toBe('Wednesday 17 March 2027');
    expect(heading.label.y - heading.label.size / 2).toBeGreaterThanOrEqual(insets.top);
    expect(heading.label.y).toBeLessThan(insets.top + 30);
  });

  it('starts from 07:00 where not every hour fits', () => {
    expectFrom(open(march17), 7);
  });

  it.each([
    ['09:30', 9],
    ['06:00', 5.5],
    ['00:15', 0],
  ])('starts a little before a first event at %s', (time, hour) => {
    const shown = open(march17, eventsOf(['2027-03-17', 'Test: late', { start_time: '18:00' }], ['2027-03-17', 'Test: first', { start_time: time }]));
    if (hour) expectFrom(shown, hour);
    else expect(firstHour(shown)).toBeCloseTo(0);
  });

  it('goes no further down than the end of the day', () => {
    const shown = open(march17, eventsOf(['2027-03-17', 'Test: night', { start_time: '23:30' }]));
    expect(shown.day.rect.y + shown.day.rect.height).toBeGreaterThanOrEqual(viewport.height - insets.bottom - 0.001);
  });

  it('keeps the all-day events under the date, above the hours', () => {
    const events = eventsOf(['2027-03-17', 'Test: all day'], ['2027-03-16', 'Test: trip', { end_date: '2027-03-18' }], ['2027-03-17', 'Test: timed', { start_time: '12:00' }]);
    const { scene, heading, timeline } = open(march17, events);
    const pieces = scene().months.find((m) => m.month === 3)!.events;
    for (const id of ['e1', 'e2']) {
      const { rect } = pieces.find((p) => p.eventId === id)!;
      expect(rect.y).toBeGreaterThanOrEqual(heading.rect.y + heading.rect.height - 0.001);
      expect(rect.y + rect.height).toBeLessThanOrEqual(timeline.shownFrom);
    }
    expect(timeline.shownFrom).toBeLessThan(viewport.height / 2);
  });

  it('goes to a day of another year', () => {
    const c = calendar(viewport);
    c.camera.showDay({ year: 2028, month: 5, day: 4 }, 0, []);
    expect(c.place()).toMatchObject({ level: 'day', year: 2028, date: { year: 2028, month: 5, day: 4 } });
  });

  it('goes back to the month, and to the whole year', () => {
    const c = open(march17);
    c.camera.showMonth(3, 0);
    expect(c.place()).toMatchObject({ level: 'month', month: 3 });
    c.camera.showWholeYear(0);
    expect(c.place().level).toBe('year');
    expect(c.camera.view).toEqual(openingView(c.camera.arrangement, viewport));
  });
});

describe.each(WINDOWS)('where a tap leads in a day ($width x $height)', (viewport) => {
  const events = readRows(
    rows(['2027-03-17', 'Test: all day'], ['2027-03-17', 'Test: timed', { start_time: '09:00', duration: '1h' }]),
  ).events;
  const open = (list = events) => {
    const c = calendar(viewport, list);
    c.camera.showDay(march17, 0, list);
    const scene = c.scene();
    const month = scene.months.find((m) => m.month === 3)!;
    const day = month.days.find((d) => d.inMonth && d.date.day === 17)!;
    const tap = (x: number, y: number) => tapStep(scene, c.camera, 'day', { x, y }, { today, range });
    return { ...c, month, day, timeline: day.timeline!, heading: day.heading!, tap };
  };
  const x = viewport.width * 0.7;

  it('edits the event tapped', () => {
    const { month, tap } = open();
    for (const id of ['e1', 'e2']) {
      const { x: left, y, width, height } = month.events.find((p) => p.eventId === id)!.rect;
      const inside = { x: Math.min(left + width, viewport.width) - 10, y: y + height / 2 };
      expect(tap(inside.x, inside.y)).toEqual({ kind: 'edit', eventId: id, date: march17 });
    }
  });

  it('adds at the half hour that was tapped', () => {
    const { timeline, tap } = open([]);
    const at = (hour: number) => tap(x, timeline.top + hour * timeline.hourHeight);
    const shown = (timeline.shownFrom - timeline.top) / timeline.hourHeight;
    const hour = Math.ceil(shown) + 3;
    expect(at(hour + 0.1)).toEqual({ kind: 'add', date: march17, time: hour * 60 });
    expect(at(hour + 0.45)).toEqual({ kind: 'add', date: march17, time: hour * 60 });
    expect(at(hour + 0.55)).toEqual({ kind: 'add', date: march17, time: hour * 60 + 30 });
  });

  it('adds an all-day event from the date and the space above the hours', () => {
    const { heading, timeline, day, tap } = open([]);
    expect(timeline.shownFrom - heading.rect.y).toBeGreaterThanOrEqual(44 - 0.001);
    expect(tap(x, heading.label.y)).toEqual({ kind: 'add', date: march17 });
    expect(tap(x, timeline.shownFrom - 3)).toEqual({ kind: 'add', date: march17 });
    expect(day.inMonth).toBe(true);
  });

  it('adds all day, not to an hour, above the hours once they are dragged', () => {
    const c = open();
    c.camera.drag(0, -2 * c.timeline.hourHeight);
    const scene = c.scene();
    const { timeline } = scene.months.flatMap((m) => m.days).find((d) => d.inMonth && d.date.day === 17 && d.timeline)!;
    expect(tapStep(scene, c.camera, 'day', { x, y: timeline!.shownFrom - 2 }, { today, range })).toEqual({ kind: 'add', date: march17 });
  });
});

describe('the date "+" fills in', () => {
  const place = (level: Level, month: number, day = 1) => ({ level, year: 2027, month, date: { year: 2027, month, day } });

  it('is the day viewed; in a month today or its first day; in the year today', () => {
    expect(addDate(place('day', 5, 9), today, range)).toEqual({ year: 2027, month: 5, day: 9 });
    expect(addDate(place('month', 3), today, range)).toEqual(today);
    expect(addDate(place('month', 4), today, range)).toEqual({ year: 2027, month: 4, day: 1 });
    expect(addDate(place('year', 5), today, range)).toEqual(today);
    expect(addDate(place('year', 5), { year: 2026, month: 12, day: 31 }, range)).toBeUndefined();
  });
});

describe('after saving', () => {
  const inDay = { level: 'day' as const, year: 2027, month: 3, date: march17 };
  const inMonth = { level: 'month' as const, year: 2027, month: 3, date: { year: 2027, month: 3, day: 1 } };
  const saved = (start_date: string, more = {}) => ({ id: 'e1', title: 'Test: saved', start_date, ...more });

  it('stays on the day the form was opened for while the event is still on it', () => {
    expect(stepAfterSaving(range, inDay, march17, saved('2027-03-17', { start_time: '10:00' }))).toBeUndefined();
    expect(stepAfterSaving(range, inDay, march17, saved('2027-03-15', { end_date: '2027-03-20' }))).toBeUndefined();
  });

  it('goes to the day an event was moved to, in this year or another', () => {
    expect(stepAfterSaving(range, inDay, march17, saved('2027-06-02'))).toEqual({ kind: 'day', date: { year: 2027, month: 6, day: 2 } });
    expect(stepAfterSaving(range, inDay, march17, saved('2028-06-02'))).toEqual({ kind: 'day', date: { year: 2028, month: 6, day: 2 } });
  });

  it('elsewhere changes the year only, as before', () => {
    expect(stepAfterSaving(range, inMonth, undefined, saved('2027-06-02'))).toBeUndefined();
    expect(stepAfterSaving(range, inMonth, undefined, saved('2028-06-02'))).toEqual({ kind: 'year', year: 2028 });
  });
});
