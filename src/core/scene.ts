/** What to draw, in screen pixels. No dependency on the browser. */
import type { YearRange } from './config';
import { type CalendarDate, addDays, isSameDate, weekdayIndex } from './dates';
import { type EventPiece, dateBand, layoutMonthEvents } from './event-layout';
import type { CalendarEvent } from './events';
import { TEXT_SIZE, dayCell, monthBox, titlePoint, weekdayPoint, withTitle, yearBounds } from './layout';
import { type Point, type Rect, type View, type Viewport, fitRect, isOnScreen, rectToScreen, toScreen } from './view';

/** A piece of text centred on (x, y), with a font size of `size` pixels. */
export interface Label extends Point {
  text: string;
  size: number;
}

export interface DayShape {
  date: CalendarDate;
  rect: Rect;
  label: Label;
  /** False for the greyed days of the neighbouring months. */
  inMonth: boolean;
  isToday: boolean;
  /** The corner circle that holds the date number; filled for today. */
  marker: Point & { radius: number };
  /** How many of the day's events there is no room to draw. */
  hidden: number;
}

export interface MonthShape {
  year: number;
  month: number;
  title: Label;
  box: Rect;
  /** The box and its title: the area that belongs to this month. */
  area: Rect;
  weekdays: Label[];
  /** Six weeks of seven days, Monday first. */
  days: DayShape[];
  events: EventPiece[];
}

export interface Scene {
  months: MonthShape[];
}

export interface SceneInput {
  range: YearRange;
  today: CalendarDate;
  view: View;
  /** When given, months wholly off screen are left out. */
  viewport?: Viewport;
  events?: readonly CalendarEvent[];
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAY_NAMES = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

const OPENING_MARGIN = 8;

/** The whole current year, or the nearest year in the range. */
export function openingView(range: YearRange, today: CalendarDate, viewport: Viewport): View {
  const year = Math.min(Math.max(today.year, range.firstYear), range.lastYear);
  return fitRect(yearBounds(range, year), viewport, OPENING_MARGIN);
}

export function buildScene({ range, today, view, viewport, events = [] }: SceneInput): Scene {
  const months: MonthShape[] = [];
  for (let year = range.firstYear; year <= range.lastYear; year++) {
    for (let month = 1; month <= 12; month++) {
      if (viewport && !isOnScreen(rectToScreen(view, withTitle(monthBox(range, year, month))), viewport)) continue;
      months.push(monthShape(range, year, month, today, view, events));
    }
  }
  return { months };
}

function monthShape(
  range: YearRange,
  year: number,
  month: number,
  today: CalendarDate,
  view: View,
  events: readonly CalendarEvent[],
): MonthShape {
  const box = monthBox(range, year, month);
  const label = (text: string, centre: Point, size: number): Label => ({
    text,
    ...toScreen(view, centre),
    size: size * view.scale,
  });

  const first = { year, month, day: 1 };
  const gridStart = addDays(first, -weekdayIndex(first));
  const days = Array.from({ length: 42 }, (_, index): DayShape => {
    const date = addDays(gridStart, index);
    const cell = dayCell(box, index);
    const inMonth = date.month === month;
    const rect = rectToScreen(view, cell);
    const band = dateBand(view.scale);
    const marker = { x: rect.x + band.size / 2, y: rect.y + band.size / 2, radius: band.size / 2 };
    return {
      date,
      rect,
      marker,
      label: { text: `${date.day}`, x: marker.x, y: marker.y, size: band.numberSize },
      inMonth,
      isToday: inMonth && isSameDate(date, today),
      hidden: 0,
    };
  });

  const { pieces, hidden } = layoutMonthEvents(days, events, view.scale);
  days.forEach((day, index) => (day.hidden = hidden[index]));

  return {
    year,
    month,
    title: label(`${MONTH_NAMES[month - 1]} ${year}`, titlePoint(box), TEXT_SIZE.title),
    box: rectToScreen(view, box),
    area: rectToScreen(view, withTitle(box)),
    weekdays: WEEKDAY_NAMES.map((name, column) => label(name, weekdayPoint(box, column), TEXT_SIZE.weekday)),
    days,
    events: pieces,
  };
}

export interface Hit {
  year: number;
  month: number;
  /** Set only over a day of this month, not a greyed neighbour. */
  date?: CalendarDate;
  /** Set only over an event. */
  eventId?: string;
}

const contains = (rect: Rect, { x, y }: Point) =>
  x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;

export function hitTest(scene: Scene, point: Point): Hit | undefined {
  const found = scene.months.find((m) => contains(m.area, point));
  if (!found) return undefined;
  const { year, month } = found;
  const day = found.days.find((d) => d.inMonth && contains(d.rect, point));
  if (!day) return { year, month };
  const piece = found.events.find((p) => contains(p.rect, point));
  return { year, month, date: day.date, ...(piece && { eventId: piece.eventId }) };
}
