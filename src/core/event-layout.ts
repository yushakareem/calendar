/**
 * Where a month's events go, in screen pixels.
 *
 * Every day cell has a date band at the top and, below it, numbered rows of one
 * line each. Multi-day bars take the same row in every cell of a week; a day's
 * other events fill the rows the bars leave. Sizes follow the size on screen:
 * each is a continuous function of the scale, so nothing jumps while zooming.
 */
import { type CalendarDate, dayNumber } from './dates';
import type { CalendarEvent, EventColour } from './events';
import type { Point, Rect } from './view';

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
  colour: EventColour;
  rect: Rect;
  /** Absent while too small to read. */
  title?: PieceText;
  /** A second line with the time, where there is room for one. */
  detail?: PieceText;
  /** The event goes on beyond this edge. */
  continuesBefore: boolean;
  continuesAfter: boolean;
}

export interface LayoutDay {
  date: CalendarDate;
  rect: Rect;
  inMonth: boolean;
}

export interface MonthEvents {
  pieces: EventPiece[];
  /** For each of the month's cells, how many of its events have no room. */
  hidden: number[];
}

/** 0 up to `from`, 1 from `to`, and a straight line between. */
const ramp = (value: number, from: number, to: number) => Math.min(Math.max((value - from) / (to - from), 0), 1);

/** The size of a date number, and of the square in the cell's corner that holds it. */
export function dateBand(scale: number): { numberSize: number; size: number } {
  const numberSize = Math.min(12 * scale, 16);
  return { numberSize, size: (numberSize * 14) / 12 };
}

function metrics(scale: number) {
  const line = Math.min(4 * scale, 18);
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
  const first = dayNumber(event.start);
  if (event.end) return { event, first, last: dayNumber(event.end) };
  const { startTime = 0, duration = 0 } = event;
  // An event ending exactly at midnight does not reach the next day.
  return { event, first, last: first + (duration ? Math.floor((startTime + duration - 1) / 1440) : 0) };
}

/** An event's part in one cell, when it is not a multi-day bar. */
interface DayItem {
  event: CalendarEvent;
  /** Minutes after midnight at which this day's part starts; -1 for all-day. */
  from: number;
  detail?: string;
  continuesBefore: boolean;
  continuesAfter: boolean;
}

function dayItem({ event, first, last }: Span, day: number): DayItem | undefined {
  if (day < first || day > last) return undefined;
  const { startTime, duration = 0 } = event;
  if (startTime === undefined) return { event, from: -1, continuesBefore: false, continuesAfter: false };
  const offset = day - first;
  const end = startTime + duration;
  const continuesBefore = offset > 0;
  const continuesAfter = day < last;
  let detail: string;
  if (!continuesBefore) detail = duration ? `${clock(startTime)} · ${length(duration)}` : clock(startTime);
  else detail = continuesAfter ? 'all day' : `until ${clock(end - offset * 1440)}`;
  return { event, from: continuesBefore ? 0 : startTime, detail, continuesBefore, continuesAfter };
}

const byName = (a: CalendarEvent, b: CalendarEvent) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id);

/** `days` are the month's six weeks of cells, Monday first. */
export function layoutMonthEvents(days: LayoutDay[], events: readonly CalendarEvent[], scale: number): MonthEvents {
  const size = metrics(scale);
  const pieces: EventPiece[] = [];
  const hidden = days.map(() => 0);

  const spans = events.map(span);
  // Only multi-day events with an end date are bars.
  const bars = spans.filter(({ event, first, last }) => event.end && last > first);
  const others = spans.filter((s) => !bars.includes(s));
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
    const shape: EventPiece = { eventId: event.id, colour: event.color, rect, continuesBefore, continuesAfter };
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
    const cellHeight = week[0].rect.height;
    const areaHeight = cellHeight - size.bandHeight - size.bottomPad;
    const rows = Math.max(Math.floor((areaHeight - size.line) / size.pitch) + 1, 0);
    const top = (row: number) => week[0].rect.y + size.bandHeight + row * size.pitch;

    // The rows that bars take in each of the week's cells, shown or not.
    const taken = week.map(() => new Set<number>());
    const ownDays = week.flatMap((day, column) => (day.inMonth ? [{ day, column, number: dayNumber(day.date) }] : []));
    if (ownDays.length === 0) continue;
    const firstDay = ownDays[0];
    const lastDay = ownDays[ownDays.length - 1];

    for (const { event, first, last } of bars) {
      if (last < firstDay.number || first > lastDay.number) continue;
      const from = ownDays.find((d) => d.number >= first)!;
      const to = ownDays.filter((d) => d.number <= last).at(-1)!;
      const columns = taken.slice(from.column, to.column + 1);
      let row = 0;
      while (columns.some((cell) => cell.has(row))) row++;
      for (const cell of columns) cell.add(row);
      if (row < rows) {
        const continues = { continuesBefore: from.number > first, continuesAfter: to.number < last };
        pieces.push(piece(event, from.day.rect, to.day.rect, { top: top(row), extra: 0 }, continues));
      } else {
        for (let column = from.column; column <= to.column; column++) hidden[start + column]++;
      }
    }

    const thisWeek = others.filter((s) => s.first <= lastDay.number && s.last >= firstDay.number);
    for (const { day, column, number } of ownDays) {
      const items = thisWeek
        .flatMap((s) => dayItem(s, number) ?? [])
        .sort((a, b) => a.from - b.from || byName(a.event, b.event));
      if (items.length === 0) continue;

      const free = Array.from({ length: rows }, (_, row) => row).filter((row) => !taken[column].has(row));
      const lowestBar = Math.max(-1, ...[...taken[column]].filter((row) => row < rows));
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
      hidden[start + column] += items.length - placed.length;

      // Spare height is shared out as second lines, but not while any event is
      // hidden: the next one to appear will need the room.
      const roomy = placed.filter(({ item, row }) => item.detail && row > lowestBar).length;
      const bottomRow = Math.max(lowestBar, ...placed.map(({ row }) => row));
      const spare = areaHeight - (bottomRow * size.pitch + size.line);
      const extra =
        hidden[start + column] || !roomy ? 0 : Math.min(size.fullDetail * size.detailGate, Math.max(spare, 0) / roomy);

      let grown = 0;
      for (const { item, row } of placed) {
        const grows = item.detail && row > lowestBar ? extra : 0;
        pieces.push(piece(item.event, day.rect, day.rect, { top: top(row) + grown, extra: grows }, item, item.detail));
        grown += grows;
      }
    }
  }
  return { pieces, hidden };
}
