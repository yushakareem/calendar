/**
 * Where a month's events go, in screen pixels.
 *
 * Zoomed far in, a day's events move to their hours (see timeline.ts). The rows
 * stop changing where that change starts, and each event is drawn part of the way
 * from its row to its hour, so nothing jumps or vanishes.
 *
 * Every day cell has a date band at the top and, below it, numbered rows of one
 * line each. Multi-day bars take the same row in every cell of a week; a day's
 * other events fill the rows the bars leave. Sizes follow the size on screen:
 * each is a continuous function of the scale, so nothing jumps while zooming.
 */
import { type CalendarDate, dayNumber } from './dates';
import { CELL_HEIGHT } from './layout';
import type { Colour } from './categories';
import { type CalendarEvent, lastDate } from './events';
import {
  SHORTEST_BLOCK,
  TIMELINE_FROM,
  type Timeline,
  dayColumn,
  lerp,
  lerpRect,
  placeSideBySide,
  ramp,
  slotRect,
  timelineOf,
  timelineShare,
} from './timeline';
import { type Point, type Rect, type Viewport, isOnScreen } from './view';

/** Left-aligned text, vertically centred on y. Drawing shortens it to fit its piece. */
export interface PieceText extends Point {
  text: string;
  size: number;
  /** 0 to 1, so that detail fades in. */
  opacity: number;
}

/** One rectangle of an event: a day of it, or the days of it within one week. */
export interface EventPiece {
  eventId: string;
  colour: Colour;
  rect: Rect;
  /** Absent while too small to read. */
  title?: PieceText;
  /** A second line with the time, where there is room for one. */
  detail?: PieceText;
  /** Below 1 while an event that had no room fades in; absent otherwise. */
  opacity?: number;
  /** Set among the hours for an all-day one, which is drawn over them. */
  allDay?: boolean;
  /** The event goes on beyond this edge. */
  continuesBefore: boolean;
  continuesAfter: boolean;
}

export interface LayoutDay {
  date: CalendarDate;
  rect: Rect;
  inMonth: boolean;
}

/** "+3 more", in the last row of a cell that cannot show all its events. */
export interface MoreLabel {
  rect: Rect;
  text: string;
  size: number;
  /** 0 where the words are too small to read and a plain mark stands for them. */
  textOpacity: number;
  opacity: number;
}

export interface MonthEvents {
  pieces: EventPiece[];
  more: MoreLabel[];
  /** For each of the month's cells, how many of its events have no room. */
  hidden: number[];
  /** For each cell, its hours, once they start to show. Only for cells on screen. */
  timelines: (Timeline | undefined)[];
}

/** The space above the hours for all-day events is at least this high, to be tapped. */
const ALL_DAY_ROOM = 44;
/** All-day events stay under the date only while they leave this much of the screen to the hours. */
const PINNED_SHARE = 0.4;

/** Lines of text grow with a taller day by this much at most. */
const LARGEST_GROWTH = 1.5;

/** The size of a date number, and of the square in the cell's corner that holds it. */
export function dateBand(scale: number): { numberSize: number; size: number } {
  const numberSize = Math.min(12 * scale, 16);
  return { numberSize, size: (numberSize * 14) / 12 };
}

/** `cellHeight` is in world units. A taller day has room for larger lines of text. */
function metrics(scale: number, cellHeight: number) {
  const roomier = Math.min(Math.max(cellHeight / CELL_HEIGHT, 1), LARGEST_GROWTH);
  const line = Math.min(4 * scale * roomier, 18);
  const textSize = Math.min(line * 0.78, 13);
  return {
    line,
    /** From the top of one row to the top of the next. */
    pitch: line * 1.15,
    textSize,
    titleOpacity: ramp(line, 8.5, 11),
    /** A detail line at most, and only once a cell is about a seventh of a laptop's width. */
    fullDetail: line * 0.9,
    detailGate: ramp(32 * scale, 130, 170),
    inset: Math.min(scale, 3),
    bandHeight: dateBand(scale).size,
    bottomPad: Math.min(0.5 * scale, 2.5),
  };
}

const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

function length(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  return [hours && `${hours}h`, minutes % 60 && `${minutes % 60}m`].filter(Boolean).join(' ');
}

/** The first and last day an event touches, as day numbers. */
interface Span {
  event: CalendarEvent;
  first: number;
  last: number;
}

function span(event: CalendarEvent): Span {
  return { event, first: dayNumber(event.start), last: dayNumber(lastDate(event)) };
}

/** Spans are worked out once for a list of events, however many months use it. */
const spansOf = new WeakMap<readonly CalendarEvent[], Span[]>();

function spansFor(events: readonly CalendarEvent[]): Span[] {
  let spans = spansOf.get(events);
  if (!spans) spansOf.set(events, (spans = events.map(span)));
  return spans;
}

/** An event's part in one cell, when it is not a multi-day bar. */
interface DayItem {
  event: CalendarEvent;
  /** Minutes after midnight at which this day's part starts; -1 for all-day. */
  from: number;
  /** Minutes after midnight at which it ends, at most 24 hours. */
  to: number;
  detail?: string;
  continuesBefore: boolean;
  continuesAfter: boolean;
}

function dayItem({ event, first, last }: Span, day: number): DayItem | undefined {
  if (day < first || day > last) return undefined;
  const { startTime, duration = 0 } = event;
  if (startTime === undefined) return { event, from: -1, to: -1, continuesBefore: false, continuesAfter: false };
  const offset = day - first;
  const end = startTime + duration;
  const continuesBefore = offset > 0;
  const continuesAfter = day < last;
  let detail: string;
  if (!continuesBefore) detail = duration ? `${clock(startTime)} · ${length(duration)}` : clock(startTime);
  else detail = continuesAfter ? 'all day' : `until ${clock(end - offset * 1440)}`;
  const from = continuesBefore ? 0 : startTime;
  const to = Math.min(end - offset * 1440 + (duration ? 0 : SHORTEST_BLOCK), 1440);
  return { event, from, to, detail, continuesBefore, continuesAfter };
}

const byName = (a: CalendarEvent, b: CalendarEvent) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id);

/**
 * `days` are the month's six weeks of cells, Monday first. With a `viewport`, the
 * hours keep to the screen, and are only worked out for days that are on it.
 */
export function layoutMonthEvents(
  days: LayoutDay[],
  events: readonly CalendarEvent[],
  scale: number,
  viewport?: Viewport,
): MonthEvents {
  const size = metrics(scale, days[0].rect.height / scale);
  const share = timelineShare(days[0].rect.height);
  const timelines: (Timeline | undefined)[] = days.map(() => undefined);
  const pieces: EventPiece[] = [];
  const hidden = days.map(() => 0);
  const more: MoreLabel[] = [];

  const spans = spansFor(events);
  // Only multi-day events with an end date are bars.
  const bars = spans.filter(({ event, first, last }) => event.end && last > first);
  const others = spans.filter(({ event, first, last }) => !(event.end && last > first));
  // Earlier bars go on top, and of two starting together the longer one.
  bars.sort((a, b) => a.first - b.first || b.last - a.last || byName(a.event, b.event));

  function piece(
    event: CalendarEvent,
    from: Rect,
    to: Rect,
    row: { top: number; extra: number },
    continues: { continuesBefore: boolean; continuesAfter: boolean },
    detail?: string,
  ): EventPiece {
    const left = from.x + (continues.continuesBefore ? 0 : size.inset);
    const right = to.x + to.width - (continues.continuesAfter ? 0 : size.inset);
    const rect = { x: left, y: row.top, width: right - left, height: size.line + row.extra };
    const x = left + size.line * 0.2;
    const { continuesBefore, continuesAfter } = continues;
    const shape: EventPiece = { eventId: event.id, colour: event.colour, rect, continuesBefore, continuesAfter };
    if (size.titleOpacity > 0) {
      shape.title = { text: event.title, x, y: row.top + size.line / 2, size: size.textSize, opacity: size.titleOpacity };
    }
    const opacity = ramp(row.extra / size.fullDetail, 0.5, 1);
    if (detail && opacity > 0) {
      const y = row.top + size.line + row.extra / 2;
      shape.detail = { text: detail, x, y, size: size.textSize * 0.9, opacity };
    }
    return shape;
  }

  for (let start = 0; start < days.length; start += 7) {
    const week = days.slice(start, start + 7);
    // Rows are set for the height at which the change to hours starts.
    const cellHeight = Math.min(week[0].rect.height, TIMELINE_FROM);
    const areaHeight = cellHeight - size.bandHeight - size.bottomPad;
    const rows = Math.max(Math.floor((areaHeight - size.line) / size.pitch) + 1, 0);
    const top = (row: number) => week[0].rect.y + size.bandHeight + row * size.pitch;

    const ownDays = week.flatMap((day, column) => (day.inMonth ? [{ day, column, number: dayNumber(day.date) }] : []));
    if (ownDays.length === 0) continue;
    const firstDay = ownDays[0];
    const lastDay = ownDays[ownDays.length - 1];
    const thisWeek = others.filter((s) => s.first <= lastDay.number && s.last >= firstDay.number);
    const itemsIn = week.map(({ date }) =>
      thisWeek.flatMap((s) => dayItem(s, dayNumber(date)) ?? []).sort((a, b) => a.from - b.from || byName(a.event, b.event)),
    );

    // Each bar keeps one row right across the week, shown or not.
    const taken = week.map(() => new Set<number>());
    const weekBars = bars.flatMap((bar) => {
      if (bar.last < firstDay.number || bar.first > lastDay.number) return [];
      const from = ownDays.find((d) => d.number >= bar.first)!;
      const to = ownDays.filter((d) => d.number <= bar.last).at(-1)!;
      const columns = taken.slice(from.column, to.column + 1);
      let row = 0;
      while (columns.some((cell) => cell.has(row))) row++;
      for (const cell of columns) cell.add(row);
      return [{ ...bar, row, from: from.column, to: to.column }];
    });
    const barsOn = (column: number) => weekBars.filter((bar) => bar.from <= column && column <= bar.to);

    // A day that cannot show everything gives up its last row to "+N more".
    const limits = week.map(() => rows);
    for (const { column } of ownDays) {
      const here = barsOn(column);
      const free = rows - here.filter((bar) => bar.row < rows).length;
      const crowded = here.some((bar) => bar.row >= rows) || itemsIn[column].length > free;
      if (crowded) limits[column] = Math.max(rows - 1, 0);
    }

    // Among the hours, the all-day events follow the date down the day.
    const tallest = Math.max(
      ...ownDays.map(({ column }) => {
        const barRows = barsOn(column).map((bar) => bar.row + 1);
        return Math.min(Math.max(0, ...barRows) + itemsIn[column].filter((item) => item.from < 0).length, rows);
      }),
    );
    const kept = viewport?.insets?.top ?? 0;
    const cell = week[0].rect;
    const headingTop = Math.min(Math.max(cell.y, kept), cell.y + cell.height - size.bandHeight);
    const stripHeight = Math.max(size.bandHeight + tallest * size.pitch, ALL_DAY_ROOM);
    const pinned = !!viewport && stripHeight <= viewport.height * PINNED_SHARE;
    const lift = pinned ? Math.max(Math.min(headingTop - cell.y, cell.height - stripHeight), 0) * share : 0;
    const pin = (shape: EventPiece) => {
      if (share === 0) return;
      shape.allDay = true;
      shape.rect = { ...shape.rect, y: shape.rect.y + lift };
      if (shape.title) shape.title.y += lift;
      if (shape.detail) shape.detail.y += lift;
    };
    const firstBar = pieces.length;

    // A bar breaks off where its row is given to "+N more", and takes up again after.
    for (const { event, first, last, row, from, to } of weekBars) {
      let open: number | undefined;
      for (let column = from; column <= to + 1; column++) {
        const shows = column <= to && row < limits[column];
        if (shows) open ??= column;
        else if (open !== undefined) {
          const continues = {
            continuesBefore: dayNumber(week[open].date) > first,
            continuesAfter: dayNumber(week[column - 1].date) < last,
          };
          pieces.push(piece(event, week[open].rect, week[column - 1].rect, { top: top(row), extra: 0 }, continues));
          open = undefined;
        }
      }
    }

    pieces.slice(firstBar).forEach(pin);

    for (const { day, column, number } of ownDays) {
      const items = itemsIn[column];
      const limit = limits[column];
      const barRows = barsOn(column).map((bar) => bar.row);
      const shownBarRows = barRows.filter((row) => row < limit);
      const free = Array.from({ length: limit }, (_, row) => row).filter((row) => !taken[column].has(row));
      const lowestBar = Math.max(-1, ...shownBarRows);
      const allDay = items.filter((item) => item.from < 0);
      const timed = items.filter((item) => item.from >= 0);

      // All-day events fill the highest free rows. Timed ones go below the
      // bars, where they can grow a second line, using gaps only if they must.
      const rest = free.slice(allDay.length);
      const below = rest.filter((row) => row > lowestBar);
      const gaps = rest.filter((row) => row < lowestBar);
      const needed = Math.min(timed.length, rest.length);
      const fromGaps = Math.max(needed - below.length, 0);
      const timedRows = [...gaps.slice(gaps.length - fromGaps), ...below.slice(0, needed - fromGaps)];
      const placed = [
        ...allDay.slice(0, free.length).map((item, i) => ({ item, row: free[i] })),
        ...timed.slice(0, needed).map((item, i) => ({ item, row: timedRows[i] })),
      ];
      hidden[start + column] = barRows.length - shownBarRows.length + items.length - placed.length;
      const label: MoreLabel | undefined =
        hidden[start + column] && rows
          ? {
              rect: { x: day.rect.x + size.inset, y: top(rows - 1), width: day.rect.width - 2 * size.inset, height: size.line },
              text: `+${hidden[start + column]} more`,
              size: size.textSize,
              textOpacity: size.titleOpacity,
              opacity: 1,
            }
          : undefined;
      if (label) more.push(label);

      // Spare height is shared out as second lines, but not while any event is
      // hidden: the next one to appear will need the room.
      const roomy = placed.filter(({ item, row }) => item.detail && row > lowestBar).length;
      const bottomRow = Math.max(lowestBar, ...placed.map(({ row }) => row));
      const spare = areaHeight - (bottomRow * size.pitch + size.line);
      const extra =
        hidden[start + column] || !roomy ? 0 : Math.min(size.fullDetail * size.detailGate, Math.max(spare, 0) / roomy);

      let grown = 0;
      // By event, not by id: a row copied in the sheet repeats its id.
      const inRows = new Map<CalendarEvent, EventPiece>();
      for (const { item, row } of placed) {
        const grows = item.detail && row > lowestBar ? extra : 0;
        const shape = piece(item.event, day.rect, day.rect, { top: top(row) + grown, extra: grows }, item, item.detail);
        inRows.set(item.event, shape);
        pieces.push(shape);
        grown += grows;
      }

      if (share === 0 || (viewport && !isOnScreen(day.rect, viewport))) continue;

      // All-day events and bars stay in their rows, above the hours. Those that
      // had no room there fade in, in the rows that timed events leave.
      const used = new Set([...shownBarRows, ...placed.filter(({ item }) => item.from < 0).map(({ row }) => row)]);
      const waiting = [
        ...barsOn(column)
          .filter((bar) => bar.row >= limit)
          .map(({ event, first, last }) => ({ event, continuesBefore: number > first, continuesAfter: number < last })),
        ...allDay.filter((item) => !inRows.has(item.event)),
      ];
      let spareRows = Array.from({ length: rows }, (_, row) => row).filter((row) => !used.has(row));
      let overflow = 0;
      if (waiting.length > spareRows.length) {
        spareRows = spareRows.filter((row) => row < rows - 1);
        overflow = waiting.length - spareRows.length;
        used.add(rows - 1);
      }
      waiting.slice(0, spareRows.length).forEach((item, i) => {
        used.add(spareRows[i]);
        const shape = piece(item.event, day.rect, day.rect, { top: top(spareRows[i]), extra: 0 }, item);
        const faded = { ...shape, opacity: share };
        // One that is all day on this day only is pinned with the others below.
        if (!allDay.some((own) => own.event === item.event)) pin(faded);
        pieces.push(faded);
        inRows.set(item.event, faded);
      });

      const rowsUsed = used.size ? Math.max(...used) + 1 : 0;
      const allDayBottom = day.rect.y + Math.max(size.bandHeight + rowsUsed * size.pitch, ALL_DAY_ROOM);
      const timeline = timelineOf(day.rect, allDayBottom, share, viewport, { pinned, lift });
      timelines[start + column] = timeline;
      const { left, width } = dayColumn(day.rect, viewport);
      const inColumn = (rect: Rect): Rect =>
        lerpRect(rect, { ...rect, x: left + size.inset, width: width - 2 * size.inset }, share);

      // Single-day all-day events keep across the screen, like the hours.
      for (const item of allDay) {
        const shape = inRows.get(item.event);
        if (!shape) continue;
        const rect = inColumn(shape.rect);
        if (shape.title) shape.title.x += rect.x - shape.rect.x;
        shape.rect = rect;
        pin(shape);
      }
      if (label) {
        label.rect = inColumn(label.rect);
        // With more all-day events than rows the label stays, counting those alone.
        if (overflow) label.rect.y += lift;
        if (!overflow) label.opacity = 1 - share;
        else if (share >= 0.5) label.text = `+${overflow} more`;
      }

      // While the top of a long event is above the date heading, its text moves down.
      const headingBottom = viewport ? headingTop + size.bandHeight : -Infinity;
      const covered = lift ? Math.max(headingBottom, timeline.shownFrom) : headingBottom;
      const slots = placeSideBySide(timed);
      timed.forEach((item, i) => {
        const target = inHours(item, slotRect(timeline, slots[i], size.inset));
        const labelsEnd = viewport ? timeline.labelLeft + timeline.gutter : -Infinity;
        keepInSight(target, labelsEnd + 4, covered);
        const current = inRows.get(item.event);
        if (current) Object.assign(current, between(current, target, share));
        else pieces.push({ ...between(target, target, share), opacity: share });
      });

      if (share >= 0.5) hidden[start + column] = overflow;
    }
  }

  if (viewport) keepTitlesInSight(pieces);
  return { pieces, more, hidden, timelines };

  /** A timed event's block among the hours, with its text. */
  function inHours(item: DayItem, rect: Rect): EventPiece {
    const textSize = Math.min(Math.max(rect.height * 0.75, 8), 13);
    const x = rect.x + 4;
    const { continuesBefore, continuesAfter, event } = item;
    return {
      eventId: event.id,
      colour: event.colour,
      rect,
      continuesBefore,
      continuesAfter,
      title: { text: event.title, x, y: rect.y + Math.min(rect.height, 18) / 2, size: textSize, opacity: 1 },
      detail: { text: item.detail!, x, y: rect.y + 23, size: textSize * 0.9, opacity: ramp(rect.height, 27, 30) },
    };
  }
}

/** The piece `t` of the way from its row to its hours. */
function between(row: EventPiece, hours: EventPiece, t: number): EventPiece {
  const text = (a: PieceText | undefined, b: PieceText): PieceText => ({
    text: b.text,
    x: lerp(a?.x ?? b.x, b.x, t),
    y: lerp(a?.y ?? b.y, b.y, t),
    size: lerp(a?.size ?? b.size, b.size, t),
    opacity: lerp(a?.opacity ?? 0, b.opacity, t),
  });
  const shape: EventPiece = { ...row, rect: lerpRect(row.rect, hours.rect, t), title: text(row.title, hours.title!) };
  const detail = text(row.detail, hours.detail!);
  // Set even when gone, so that copying this piece over the row's clears it.
  shape.detail = detail.opacity > 0 ? detail : undefined;
  return shape;
}

/** Moves a block's text clear of the hour labels and the date, as far as the block allows. */
function keepInSight({ rect, title, detail }: EventPiece, left: number, top: number): void {
  const half = Math.min(rect.height, 18) / 2;
  const right = Math.max(Math.min(left, rect.x + rect.width - 40) - title!.x, 0);
  const down = Math.max(Math.min(top + half, rect.y + rect.height - half) - title!.y, 0);
  for (const text of [title!, detail!]) {
    text.x += right;
    text.y += down;
  }
}

/** Titles of pieces that start off the left of the screen move onto it. */
function keepTitlesInSight(pieces: EventPiece[]): void {
  for (const { rect, title, detail } of pieces) {
    if (!title || title.x >= 4) continue;
    const moved = Math.max(Math.min(4, rect.x + rect.width - 40) - title.x, 0);
    title.x += moved;
    if (detail) detail.x += moved;
  }
}
