/** What to draw, in screen pixels. No dependency on the browser. */
import { type CalendarDate, addDays, isSameDate, weekdayIndex } from './dates';
import { type EventPiece, type MoreLabel, dateBand, layoutMonthEvents } from './event-layout';
import type { CalendarEvent } from './events';
import { type Timeline, timeAt } from './timeline';
import {
  type Arrangement,
  TEXT_SIZE,
  YEAR_MARGIN,
  dayCell,
  monthBox,
  titlePoint,
  weekdayPoint,
  withTitle,
  yearBounds,
} from './layout';
import {
  type Point,
  type Rect,
  type View,
  type Viewport,
  fitRect,
  isOnScreen,
  rectToScreen,
  toScreen,
} from './view';

/** A piece of text centred on (x, y), with a font size of `size` pixels. */
export interface Label extends Point {
  text: string;
  size: number;
}

export interface DayShape {
  date: CalendarDate;
  rect: Rect;
  label: Label;
  /** The number and its circle give way to the full date at the deepest zoom. */
  numberOpacity: number;
  /** False for the greyed days of the neighbouring months. */
  inMonth: boolean;
  isToday: boolean;
  /** The corner circle that holds the date number; filled for today. */
  marker: Point & { radius: number };
  /** How many of the day's events there is no room to draw. */
  hidden: number;
  /** The day's hours, once zoomed far enough in for them to show. */
  timeline?: Timeline;
  /** The full date, staying at the top of the day while the user drags within it. */
  heading?: DayHeading;
}

export interface DayHeading {
  rect: Rect;
  label: Label;
  opacity: number;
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
  more: MoreLabel[];
}

export interface Scene {
  months: MonthShape[];
}

export interface SceneInput {
  /** The one year on the surface. */
  year: number;
  arrangement: Arrangement;
  today: CalendarDate;
  view: View;
  /** When given, months wholly off screen are left out. */
  viewport?: Viewport;
  events?: readonly CalendarEvent[];
}

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const FULL_WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const WEEKDAY_NAMES = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

/** Month titles and weekday headings grow with the zoom up to these sizes. */
const LARGEST_TITLE = 28;
const LARGEST_WEEKDAY = 15;
/** Between a date number's circle and the left border of its cell, at most. */
const NUMBER_GAP = 3;

/** The whole year. */
export function openingView(arrangement: Arrangement, viewport: Viewport): View {
  return fitRect(yearBounds(arrangement), viewport, YEAR_MARGIN);
}

export function buildScene({ year, arrangement, today, view, viewport, events = [] }: SceneInput): Scene {
  const months: MonthShape[] = [];
  for (let month = 1; month <= 12; month++) {
    if (viewport && !isOnScreen(rectToScreen(view, withTitle(monthBox(arrangement, month))), viewport)) continue;
    months.push(monthShape(arrangement, year, month, today, view, events, viewport));
  }
  return { months };
}

function monthShape(
  arrangement: Arrangement,
  year: number,
  month: number,
  today: CalendarDate,
  view: View,
  events: readonly CalendarEvent[],
  viewport?: Viewport,
): MonthShape {
  const box = monthBox(arrangement, month);
  // A heading sits in the middle of its space, until that grows much taller
  // than the text: then it stays close above what it heads.
  const label = (text: string, centre: Point, below: number, size: number, largest: number): Label => {
    const shown = Math.min(size * view.scale, largest);
    const edge = toScreen(view, { x: centre.x, y: below });
    return { text, x: edge.x, y: edge.y - Math.min((below - centre.y) * view.scale, shown), size: shown };
  };

  const first = { year, month, day: 1 };
  const gridStart = addDays(first, -weekdayIndex(first));
  const days = Array.from({ length: 42 }, (_, index): DayShape => {
    const date = addDays(gridStart, index);
    const cell = dayCell(arrangement, box, index);
    const inMonth = date.month === month;
    const rect = rectToScreen(view, cell);
    const band = dateBand(view.scale);
    const gap = Math.min(2.5 * view.scale, NUMBER_GAP);
    const marker = { x: rect.x + gap + band.size / 2, y: rect.y + band.size / 2, radius: band.size / 2 };
    return {
      date,
      rect,
      marker,
      label: { text: `${date.day}`, x: marker.x, y: marker.y, size: band.numberSize },
      numberOpacity: 1,
      inMonth,
      isToday: inMonth && isSameDate(date, today),
      hidden: 0,
    };
  });

  const { pieces, more, hidden, timelines } = layoutMonthEvents(days, events, view.scale, viewport);
  days.forEach((day, index) => {
    day.hidden = hidden[index];
    const timeline = timelines[index];
    if (!timeline) return;
    day.timeline = timeline;
    day.heading = heading(day, timeline, dateBand(view.scale), viewport);
    day.numberOpacity = 1 - timeline.opacity;
  });

  return {
    year,
    month,
    title: label(`${MONTH_NAMES[month - 1]} ${year}`, titlePoint(box), box.y, TEXT_SIZE.title, LARGEST_TITLE),
    box: rectToScreen(view, box),
    area: rectToScreen(view, withTitle(box)),
    weekdays: WEEKDAY_NAMES.map((name, column) =>
      label(name, weekdayPoint(box, column), dayCell(arrangement, box, 0).y, TEXT_SIZE.weekday, LARGEST_WEEKDAY),
    ),
    days,
    events: pieces,
    more,
  };
}

/** The date across the top of a day's hours, such as "Thursday 13 May 2027". */
function heading(
  { date, rect }: DayShape,
  { left, width, opacity }: Timeline,
  band: { size: number; numberSize: number },
  viewport?: Viewport,
): DayHeading {
  // The date stays below the room kept at the top, as far as its day allows.
  const kept = viewport?.insets?.top ?? 0;
  const y = viewport ? Math.min(Math.max(rect.y, kept), rect.y + rect.height - band.size) : rect.y;
  // Its white ground reaches up through that room, so that hours do not show above it.
  const top = viewport ? Math.min(Math.max(rect.y, y - kept), y) : y;
  const text = `${FULL_WEEKDAY_NAMES[weekdayIndex(date)]} ${date.day} ${MONTH_NAMES[date.month - 1]} ${date.year}`;
  // Across the part of the day that is on screen.
  const from = viewport ? Math.max(rect.x, 0) : left;
  const to = viewport ? Math.min(rect.x + rect.width, viewport.width) : left + width;
  return {
    rect: { x: from, y: top, width: to - from, height: y + band.size - top },
    label: { text, x: (from + to) / 2, y: y + band.size / 2, size: band.numberSize },
    opacity,
  };
}

export interface Hit {
  year: number;
  month: number;
  /** Set only over a day of this month, not a greyed neighbour. */
  date?: CalendarDate;
  /** Set only over an event. */
  eventId?: string;
  /** Minutes after midnight, to the quarter hour. Only over a day's hours. */
  time?: number;
}

export const contains = (rect: Rect, { x, y }: Point) =>
  x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;

export function hitTest(scene: Scene, point: Point): Hit | undefined {
  const found = scene.months.find((m) => contains(m.area, point));
  if (!found) return undefined;
  const { year, month } = found;
  const day = found.days.find((d) => d.inMonth && contains(d.rect, point));
  if (!day) return { year, month };
  const hit: Hit = { year, month, date: day.date };
  const { heading, timeline } = day;
  if (heading && heading.opacity >= 0.5 && contains(heading.rect, point)) return hit;
  // Hours dragged up under the all-day area are not there to be clicked.
  const above = !!timeline && point.y < timeline.shownFrom;
  // The last drawn is on top. One still faint is not yet there to be clicked.
  for (let i = found.events.length - 1; i >= 0; i--) {
    const { rect, eventId, opacity = 1, allDay } = found.events[i];
    if (opacity >= 0.5 && (!above || allDay) && contains(rect, point)) {
      hit.eventId = eventId;
      break;
    }
  }
  const time = timeline && timeline.opacity >= 0.5 ? timeAt(timeline, point) : undefined;
  if (time !== undefined) hit.time = time;
  return hit;
}
