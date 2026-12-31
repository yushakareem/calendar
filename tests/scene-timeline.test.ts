import { describe, expect, it } from 'vitest';
import { createCamera } from '../src/core/camera';
import type { EventRow } from '../src/core/events';
import { sampleRows } from '../src/core/sample-events';
import { type Scene, hitTest } from '../src/core/scene';
import type { View, Viewport } from '../src/core/view';
import { type Row, TALL, WIDE, dayOf, on, overlaps, range, rows, show, today } from './scene-helpers';
import { TIMELINE_FROM, TIMELINE_TO } from '../src/core/timeline';

const laptop = { width: 1440, height: 800 };
const phone = { width: 390, height: 700 };

const cameraFor = (viewport: Viewport) => createCamera({ range, today, viewport, reducedMotion: () => true });
/** Wide for the laptop, tall for the phone. */
const arrangementOf = (viewport: Viewport) => cameraFor(viewport).arrangement;

/** The deepest view of a screen, with the middle of a day of January 2027 in the middle. */
function deepest(viewport: Viewport, day = 12): View {
  const camera = cameraFor(viewport);
  camera.pinch({ x: 0, y: 0 }, { x: 0, y: 0 }, 1e9);
  const { scale } = camera.view;
  const cell = dayOf(show([], 1, undefined, camera.arrangement).month(2027, 1), day).rect;
  return { x: cell.x + cell.width / 2 - viewport.width / 2 / scale, y: cell.y + cell.height / 2 - viewport.height / 2 / scale, scale };
}

/** The scene of a screen, arranged to suit it. */
const shownOn = (list: EventRow[], view: View, viewport: Viewport) => show(list, view, viewport, arrangementOf(viewport));

/** One day of January 2027 at the deepest zoom of a laptop. */
function close(list: EventRow[], day = 12, viewport: Viewport = laptop) {
  const { scene, month } = shownOn(list, deepest(viewport, day), viewport);
  const january = month(2027, 1);
  const cell = dayOf(january, day);
  const timeline = cell.timeline!;
  /** Where a time of day falls, in screen pixels. */
  const at = (hours: number) => timeline.top + hours * timeline.hourHeight;
  return { scene, month: january, cell, timeline, at, events: on(january, day) };
}

const timed = (start_time: string, duration?: string, title = 'Test: a'): Row => [
  '2027-01-12',
  title,
  duration ? { start_time, duration } : { start_time },
];

describe('the hourly timeline', () => {
  it('runs through all 24 hours inside the day, with readable labels', () => {
    for (const viewport of [laptop, phone]) {
      const { cell, timeline, at } = close([], 12, viewport);
      expect(timeline.opacity).toBe(1);
      expect(at(0)).toBeGreaterThan(cell.rect.y);
      expect(at(24)).toBeLessThanOrEqual(cell.rect.y + cell.rect.height);
      expect(timeline.hourHeight).toBeGreaterThan(24);
      // Every hour can be brought on screen by dragging.
      const view = deepest(viewport);
      const seen = new Set<string>();
      for (let down = -48; down <= 48; down++) {
        const scene = shownOn([], { ...view, y: view.y + down }, viewport);
        for (const hour of dayOf(scene.month(2027, 1), 12).timeline?.hours ?? []) {
          if (hour.y > 0 && hour.y < viewport.height && hour.opacity === 1) seen.add(hour.text);
        }
      }
      expect([...seen].sort()).toEqual(Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00`));
    }
  });

  it('places an event by its start and duration', () => {
    const { at, events } = close(rows(timed('14:20', '1h 30m')));
    expect(events[0].rect.y).toBeCloseTo(at(14 + 20 / 60), 0);
    expect(Math.abs(events[0].rect.y + events[0].rect.height - at(15 + 50 / 60))).toBeLessThanOrEqual(1);
    expect(events[0].title?.text).toBe('Test: a');
    expect(events[0].detail?.text).toBe('14:20 · 1h 30m');
  });

  it('draws an event without a duration, or a very short one, as 30 minutes', () => {
    for (const duration of [undefined, '5m']) {
      const { timeline, events } = close(rows(timed('09:00', duration)));
      expect(Math.abs(events[0].rect.height - timeline.hourHeight / 2)).toBeLessThanOrEqual(1);
      expect(events[0].title!.size).toBeGreaterThanOrEqual(10);
    }
  });

  it('keeps an event late in the evening inside its day', () => {
    const { at, events } = close(rows(timed('23:50')));
    expect(events[0].rect.y + events[0].rect.height).toBeLessThanOrEqual(at(24));
  });

  it('puts overlapping events side by side, and later ones full width again', () => {
    const { events } = close(rows(timed('09:00', '2h'), timed('10:00', '2h'), timed('10:30'), timed('14:00', '1h')));
    for (const [i, piece] of events.entries()) {
      for (const other of events.slice(i + 1)) expect(overlaps(piece.rect, other.rect)).toBe(false);
    }
    const [first, second, third, later] = ['e1', 'e2', 'e3', 'e4'].map((id) => events.find((p) => p.eventId === id)!);
    expect(second.rect.x).toBeGreaterThan(first.rect.x);
    expect(third.rect.x).toBeGreaterThan(second.rect.x);
    expect(later.rect.width).toBeGreaterThan(2.5 * first.rect.width);
  });

  it('treats a missing duration as 30 minutes when looking for overlaps', () => {
    const { events } = close(rows(timed('09:00'), timed('09:20'), timed('09:50')));
    const [a, b, c] = ['e1', 'e2', 'e3'].map((id) => events.find((p) => p.eventId === id)!.rect);
    expect(b.x).toBeGreaterThan(a.x);
    expect(c.x).toBe(a.x);
  });

  it('keeps many simultaneous events apart and clickable on a phone', () => {
    const list = rows(...Array.from({ length: 12 }, () => timed('09:00', '1h')));
    const view = deepest(phone);
    const first = dayOf(shownOn(list, view, phone).month(2027, 1), 12).timeline!;
    // Bring 09:00 to the middle of the screen.
    const nine = { ...view, y: view.y + (first.top + 9.5 * first.hourHeight - 350) / view.scale };
    const { scene, month } = shownOn(list, nine, phone);
    const pieces = on(month(2027, 1), 12);
    expect(pieces).toHaveLength(12);
    for (const { rect, eventId } of pieces) {
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(phone.width);
      expect(rect.width).toBeGreaterThan(20);
      expect(hitTest(scene, { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 })?.eventId).toBe(eventId);
    }
  });

  it('shows all-day and multi-day events above the hours', () => {
    const list = rows(
      ['2027-01-11', 'Test: trip', { end_date: '2027-01-13' }],
      ['2027-01-12', 'Test: books due'],
      timed('00:00', '1h'),
    );
    // From the top of the day; dragged further, the all-day events follow the date.
    const deep = deepest(laptop);
    const top = dayOf(shownOn([], deep, laptop).month(2027, 1), 12).rect.y / deep.scale;
    const { month } = shownOn(list, { ...deep, y: deep.y + top }, laptop);
    const january = month(2027, 1);
    const events = on(january, 12);
    const { top: hours, hourHeight } = dayOf(january, 12).timeline!;
    const at = (hour: number) => hours + hour * hourHeight;
    expect(events.map((p) => p.eventId)).toEqual(['e1', 'e2', 'e3']);
    for (const allDay of events.slice(0, 2)) expect(allDay.rect.y + allDay.rect.height).toBeLessThanOrEqual(at(0));
  });

  it('counts the all-day events that not even the deepest zoom has room for', () => {
    const list = rows(...Array.from({ length: 30 }, (_, i): Row => ['2027-01-12', `Test: note ${i}`]), timed('12:00'));
    const { month, cell, events } = close(list);
    const allDay = events.filter((p) => p.eventId !== 'e31');
    expect(cell.hidden).toBeGreaterThan(0);
    expect(cell.hidden).toBe(30 - allDay.length);
    expect(month.more.map((m) => [m.text, m.opacity])).toEqual([[`+${cell.hidden} more`, 1]]);
    expect(events).toHaveLength(allDay.length + 1);
    expect(cell.timeline!.hourHeight).toBeGreaterThan(24);
  });

  it('continues an event that passes midnight at the top of the next day', () => {
    const list = rows(timed('22:00', '4h'));
    const first = close(list, 12);
    expect(Math.abs(first.events[0].rect.y + first.events[0].rect.height - first.at(24))).toBeLessThanOrEqual(1.001);
    const next = close(list, 13);
    expect(next.events[0]).toMatchObject({ eventId: 'e1', continuesBefore: true });
    expect(next.events[0].rect.y).toBeCloseTo(next.at(0), 0);
    expect(Math.abs(next.events[0].rect.y + next.events[0].rect.height - next.at(2))).toBeLessThanOrEqual(1.001);
  });
});

describe('the labels while dragging within a day', () => {
  it.each([laptop, phone])('keeps the full date and the hours on screen on $width x $height', (viewport) => {
    const view = deepest(viewport);
    const start = dayOf(shownOn([], view, viewport).month(2027, 1), 12).rect;
    // From the top of the day to its bottom, and across it.
    for (const down of [0, 0.3, 0.7, 1]) {
      for (const across of [0, 0.5, 1]) {
        const dx = start.x + across * Math.max(start.width - viewport.width, 0);
        const dy = start.y + down * (start.height - viewport.height);
        const moved = { ...view, x: view.x + dx / view.scale, y: view.y + dy / view.scale };
        const { heading, timeline } = dayOf(shownOn([], moved, viewport).month(2027, 1), 12);
        expect(heading!.label.text).toBe('Tuesday 12 January 2027');
        expect(heading!.rect.y).toBeCloseTo(0);
        expect(heading!.rect.x).toBeCloseTo(0);
        expect(heading!.rect.width).toBeCloseTo(viewport.width);
        expect(timeline!.left).toBeCloseTo(0);
        expect(timeline!.gutter).toBeGreaterThanOrEqual(40);
      }
    }
  });

  it('keeps them on screen when a day no wider than the screen is dragged sideways', () => {
    const view = deepest(laptop);
    const list = rows(timed('12:00', '1h'));
    // A third of the day is dragged off to the left.
    const moved = { ...view, x: view.x + 480 / view.scale };
    const month = shownOn(list, moved, laptop).month(2027, 1);
    const { rect, heading, timeline } = dayOf(month, 12);
    expect(rect.x).toBeCloseTo(-480);
    expect(timeline!.labelLeft).toBeCloseTo(0);
    expect(heading!.rect.x).toBeCloseTo(0);
    expect(heading!.rect.width).toBeCloseTo(960);
    expect(heading!.label.x).toBeCloseTo(480);
    expect(on(month, 12)[0].title!.x).toBeGreaterThanOrEqual(timeline!.gutter);
  });

  it('keeps the title of a long event below the date', () => {
    const view = deepest(laptop);
    const list = rows(timed('00:00', '23h'));
    const dy = dayOf(shownOn([], view, laptop).month(2027, 1), 12).rect;
    const bottom = { ...view, y: view.y + (dy.y + dy.height - laptop.height) / view.scale };
    const month = shownOn(list, bottom, laptop).month(2027, 1);
    const { heading } = dayOf(month, 12);
    expect(on(month, 12)[0].title!.y).toBeGreaterThan(heading!.rect.y + heading!.rect.height);
  });
});

describe('the date in a window with room kept at the top', () => {
  const viewport = { ...laptop, insets: { top: 56, right: 0, bottom: 60, left: 0 } };

  it('stays just below that room, on white that reaches the top of the screen', () => {
    const view = deepest(viewport);
    const list = rows(timed('00:00', '23h'));
    const cell = dayOf(shownOn([], view, viewport).month(2027, 1), 12).rect;
    const down = { ...view, y: view.y + (cell.y + 300) / view.scale };
    const month = shownOn(list, down, viewport).month(2027, 1);
    const { heading } = dayOf(month, 12);
    expect(heading!.rect.y).toBeCloseTo(0);
    expect(heading!.label.y).toBeGreaterThan(56);
    expect(on(month, 12)[0].title!.y).toBeGreaterThan(heading!.rect.y + heading!.rect.height);
  });
});

describe('what is under a point in the timeline', () => {
  it('gives the time, to the quarter hour', () => {
    const { scene, at, timeline } = close(rows(timed('14:00', '1h')));
    const hit = hitTest(scene, { x: timeline.left + 200, y: at(9 + 20 / 60) });
    expect(hit).toEqual({ year: 2027, month: 1, date: { year: 2027, month: 1, day: 12 }, time: 9 * 60 + 15 });
    expect(hitTest(scene, { x: timeline.left + 200, y: at(14.5) })).toMatchObject({ eventId: 'e1', time: 14 * 60 + 30 });
  });

  it('gives neither event nor time on the date heading', () => {
    const view = deepest(laptop);
    const cell = dayOf(shownOn([], view, laptop).month(2027, 1), 12).rect;
    const list = rows(timed('00:00', '23h'));
    const down = { ...view, y: view.y + (cell.y + 200) / view.scale };
    const { scene } = shownOn(list, down, laptop);
    expect(hitTest(scene, { x: 700, y: 5 })).toEqual({ year: 2027, month: 1, date: { year: 2027, month: 1, day: 12 } });
  });
});

describe.each([
  ['tall', TALL],
  ['wide', WIDE],
])('the change from rows to the timeline, %s', (_name, arrangement) => {
  /** Where the change starts and ends for days of this height. */
  const from = TIMELINE_FROM / arrangement.cellHeight;
  const to = TIMELINE_TO / arrangement.cellHeight;
  const shown = (list: EventRow[], view: number | View) => show(list, view, undefined, arrangement);
  const busy = rows(
    ['2027-01-11', 'Test: trip', { end_date: '2027-01-13' }],
    ['2027-01-12', 'Test: books due'],
    ...Array.from({ length: 30 }, (_, i): Row => timed(`${String(i % 23).padStart(2, '0')}:${i % 2 ? '30' : '00'}`, '45m')),
    timed('22:00', '4h'),
  );

  /** Every piece of event on the 12th, about the middle of that day, by event. */
  function sweep(list: EventRow[], step: (before: Scene, after: Scene, scale: number) => void) {
    const cell = dayOf(shown([], 1).month(2027, 1), 12).rect;
    let before: Scene | undefined;
    for (let scale = from / 2; scale < to * 1.6; scale *= 1.005) {
      const view = { x: cell.x - 2, y: cell.y - 2, scale };
      const after = shown(list, view).scene;
      if (before) step(before, after, scale);
      before = after;
    }
  }

  const january = (scene: Scene) => scene.months.find((m) => m.month === 1)!;

  it('never makes an event jump or vanish', () => {
    sweep(busy, (before, after, scale) => {
      const now = on(january(after), 12);
      const cell = dayOf(january(after), 12).rect;
      for (const old of on(january(before), 12)) {
        const same = now.filter((p) => p.eventId === old.eventId);
        expect(same.length, `${old.eventId} at ${scale}`).toBeGreaterThan(0);
        const [next] = same;
        // A step of half a percent: nothing moves by more than a twentieth of the cell.
        for (const side of ['x', 'y', 'width', 'height'] as const) {
          const grown = side === 'x' || side === 'width' ? cell.width : cell.height;
          expect(Math.abs(next.rect[side] - old.rect[side] * 1.005), `${old.eventId} ${side} at ${scale}`).toBeLessThan(grown / 20);
        }
        expect((next.opacity ?? 1) - (old.opacity ?? 1)).toBeGreaterThanOrEqual(-0.001);
      }
      // Whatever appears does so faintly.
      const had = new Set(on(january(before), 12).map((p) => p.eventId));
      for (const piece of now) if (!had.has(piece.eventId) && scale > from * 1.01) expect(piece.opacity).toBeLessThan(0.1);
    });
  });

  it('starts and ends where rows and timeline do', () => {
    const at = (scale: number) => dayOf(january(shown(busy, scale).scene), 12);
    expect(at(from * 0.99).timeline).toBeUndefined();
    expect(at(to * 1.1).timeline?.opacity).toBe(1);
    expect(at(to * 1.1).hidden).toBe(0);
    expect(on(january(shown(busy, to * 1.1).scene), 12)).toHaveLength(33);
  });

  it('shows every sample event at the deepest zoom', () => {
    const { month } = shown([...sampleRows], to * 1.1);
    const all = [2027, 2028].flatMap((year) => Array.from({ length: 12 }, (_, i) => month(year, i + 1)));
    expect(new Set(all.flatMap((m) => m.events.map((p) => p.eventId))).size).toBe(sampleRows.length);
  });
});
