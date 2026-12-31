/**
 * The three levels, year, month and day: which one is on screen, and where. It
 * goes by what is shown, so that it holds after free zooming and dragging. No DOM.
 */
import { type Shape, monthAt, monthTarget, monthView, nearestDate } from './camera';
import type { YearRange } from './config';
import { type CalendarDate, dayNumber } from './dates';
import { type EventRow, lastDate, readRow } from './events';
import { type Scene, contains, hitTest, openingView } from './scene';
import { timeAt, timelineShare } from './timeline';
import { type Point, type Rect, type View, freeArea } from './view';
import { yearAfterSaving } from './years';

export type Level = 'year' | 'month' | 'day';

/** What the camera shows. */
export interface Sight extends Shape {
  year: number;
  view: View;
}

export interface Place {
  level: Level;
  year: number;
  month: number;
  /** In a day, the one in the middle; else the month's first day. */
  date: CalendarDate;
}

/** The hours are what the user sees once they are this far in, and until this far out. */
const HOURS_SEEN = 0.5;
const HOURS_GONE = 0.4;
/** How far past halfway between year and month the zoom must be to change over. */
const LEEWAY = 1.04;

const away = (rect: Rect, x: number, y: number) =>
  Math.hypot(Math.max(rect.x - x, x - rect.x - rect.width, 0), Math.max(rect.y - y, y - rect.y - rect.height, 0));

/** `before` is the level last shown, which holds on for a little so that it cannot flicker. */
export function placeShown(scene: Scene, sight: Sight, before?: Level): Place {
  const { year, view, viewport, arrangement } = sight;
  const free = freeArea(viewport);
  const x = free.x + free.width / 2;
  const y = free.y + free.height / 2;

  const enough = before === 'day' ? HOURS_GONE : HOURS_SEEN;
  if (timelineShare(arrangement.cellHeight * view.scale) >= enough) {
    const days = scene.months.flatMap((m) => m.days.filter((d) => d.inMonth && away(d.rect, x, y) < free.height / 2));
    const [nearest] = days.sort((a, b) => away(a.rect, x, y) - away(b.rect, x, y));
    if (nearest) return { level: 'day', year, month: nearest.date.month, date: nearest.date };
  }

  const month = monthAt(arrangement, { x: view.x + x / view.scale, y: view.y + y / view.scale });
  // Halfway, in zoom, between the whole year and a month that fills the screen.
  const whole = openingView(arrangement, viewport).scale;
  const halfway = Math.sqrt(whole * monthView(sight, month).scale);
  const leeway = before === undefined ? 1 : before === 'year' ? LEEWAY : 1 / LEEWAY;
  const level = view.scale > halfway * leeway ? 'month' : 'year';
  return { level, year, month, date: { year, month, day: 1 } };
}

export type Step =
  | { kind: 'month'; month: number }
  | { kind: 'day'; date: CalendarDate }
  | { kind: 'edit'; eventId: string; date: CalendarDate }
  /** Without a time it is all day. */
  | { kind: 'add'; date: CalendarDate; time?: number };

/** A tap on an empty hour adds at the start of the half hour it is in. */
const SLOT = 30;

export interface Calendar {
  today: CalendarDate;
  range: YearRange;
}

/** Whether the view is where going to the month would put it. */
function isShown(sight: Sight, month: number): boolean {
  const { view } = sight;
  const to = monthTarget(sight, month);
  const off = Math.hypot(view.x - to.x, view.y - to.y) * view.scale;
  return off < 4 && Math.abs(view.scale / to.scale - 1) < 0.01;
}

/** Where a tap leads from a level, and undefined where nothing is under it. */
export function tapStep(
  scene: Scene,
  sight: Sight,
  level: Level,
  point: Point,
  { today, range }: Calendar,
): Step | undefined {
  const hit = hitTest(scene, point);
  if (!hit) return undefined;
  const { month, date } = hit;
  if (level === 'year') return { kind: 'month', month };
  const shown = scene.months.find((m) => m.month === month)!;
  if (date) {
    const timeline = level === 'day' ? shown.days.find((d) => d.inMonth && contains(d.rect, point))!.timeline : undefined;
    if (!timeline) return { kind: 'day', date };
    if (hit.eventId) return { kind: 'edit', eventId: hit.eventId, date };
    const time = point.y < timeline.shownFrom ? undefined : timeAt(timeline, point);
    return time === undefined ? { kind: 'add', date } : { kind: 'add', date, time: time - (time % SLOT) };
  }
  const grey = shown.days.find((d) => !d.inMonth && contains(d.rect, point))?.date;
  if (grey) return { kind: 'day', date: nearestDate(range, grey) };
  // Its title or weekdays: to the month, or on into it once it is in place.
  if (!isShown(sight, month)) return { kind: 'month', month };
  const current = today.year === hit.year && today.month === month;
  return { kind: 'day', date: current ? today : { year: hit.year, month, day: 1 } };
}

/** The date "+" fills in, or none when today is not in the calendar. */
export function addDate({ level, year, month, date }: Place, today: CalendarDate, range: YearRange): CalendarDate | undefined {
  if (level === 'day') return date;
  if (level === 'month') return today.year === year && today.month === month ? today : date;
  return today.year >= range.firstYear && today.year <= range.lastYear ? today : undefined;
}

/**
 * Where to go once an event is saved, so that it is in front of the user.
 * `formDay` is the day the form was opened for from a day, which is stayed on
 * while the event is on it. Elsewhere only the year changes.
 */
export function stepAfterSaving(
  range: YearRange,
  place: Place,
  formDay: CalendarDate | undefined,
  row: EventRow,
): { kind: 'day'; date: CalendarDate } | { kind: 'year'; year: number } | undefined {
  const result = readRow(row);
  if (!result.ok) return undefined;
  if (formDay) {
    const { start } = result.event;
    const on = dayNumber(formDay);
    if (dayNumber(start) <= on && on <= dayNumber(lastDate(result.event))) return undefined;
    return { kind: 'day', date: nearestDate(range, start) };
  }
  const year = yearAfterSaving(range, place.year, row);
  return year === place.year ? undefined : { kind: 'year', year };
}
