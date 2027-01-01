/** The event rules: turns a sheet row into a valid event, or says why it cannot. */
import { type Category, type Colour, type ShownCategory, categoryKey, readCategories } from './categories';
import { type CalendarDate, addDays, dayNumber, isSameDate } from './dates';

export const COLUMNS = ['id', 'start_date', 'end_date', 'start_time', 'duration', 'title', 'category'] as const;
export type Column = (typeof COLUMNS)[number];

/** A row as stored: text values under the column names. A missing column is an empty cell. */
export type EventRow = Readonly<Partial<Record<Column, string>>>;

export interface CalendarEvent {
  id: string;
  title: string;
  start: CalendarDate;
  /** The last day, inclusive. An event that has one is all-day. */
  end?: CalendarDate;
  /** Minutes after midnight. An event without one is all-day. */
  startTime?: number;
  /** Minutes. Only with a start time. */
  duration?: number;
  /** Its category's colour; grey without one. */
  colour: Colour;
}

export type RowResult = { ok: true; event: CalendarEvent } | { ok: false; error: string };

export interface RowError {
  /** The row's place in the list, counted from 1. */
  number: number;
  /** Empty if the row has none. */
  title: string;
  message: string;
}

/** A longer event needs an end date instead. */
const LONGEST_DURATION = 7 * 24 * 60;

class Unreadable extends Error {}

const fail = (message: string): never => {
  throw new Unreadable(message);
};

/** The cell's text, or undefined for an empty cell or "-". */
function cell(row: EventRow, column: Column): string | undefined {
  const text = (row[column] ?? '').trim();
  return text === '' || text === '-' ? undefined : text;
}

function parseDate(text: string, column: Column): CalendarDate {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) fail(`${column} "${text}" is not a date like 2027-01-03`);
  const [, year, month, day] = match!.map(Number);
  const date = { year, month, day };
  // Date arithmetic rolls 30 February over into March; a real date stays put.
  if (!isSameDate(date, addDays(date, 0))) fail(`${column} "${text}" is not a real date`);
  return date;
}

function parseTime(text: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text);
  if (!match) fail(`start_time "${text}" is not a time like 14:20`);
  return Number(match![1]) * 60 + Number(match![2]);
}

/** "1h 30m" or "1 hr 30 mins", with either part on its own. */
function parseDuration(text: string): number {
  const match = /^(?:(\d+)\s*(?:h|hrs?)(?![a-z]))?\s*(?:(\d+)\s*(?:m|mins?))?$/i.exec(text);
  const [, hours, minutes] = match ?? [];
  const total = Number(hours ?? 0) * 60 + Number(minutes ?? 0);
  if (!match || total === 0 || total > LONGEST_DURATION || (hours && Number(minutes) >= 60)) {
    fail(`duration "${text}" is not a length like 1h 30m (at most 168h)`);
  }
  return total;
}

function parse(row: EventRow): CalendarEvent {
  const startText = cell(row, 'start_date') ?? fail('start_date is missing');
  const title = cell(row, 'title') ?? fail('title is missing');
  const event: CalendarEvent = {
    id: cell(row, 'id') ?? '',
    title,
    start: parseDate(startText, 'start_date'),
    colour: 'grey',
  };

  const end = cell(row, 'end_date');
  const startTime = cell(row, 'start_time');
  const duration = cell(row, 'duration');
  if (end) {
    event.end = parseDate(end, 'end_date');
    if (dayNumber(event.end) < dayNumber(event.start)) fail('end_date is before start_date');
    if (startTime || duration) fail('an event with an end_date is all-day, so it cannot have a start_time or duration');
  }
  if (startTime) event.startTime = parseTime(startTime);
  if (duration) {
    if (!startTime) fail('duration needs a start_time');
    event.duration = parseDuration(duration);
  }
  return event;
}

/** The last day an event touches. One ending exactly at midnight does not reach the next. */
export function lastDate({ start, end, startTime = 0, duration = 0 }: CalendarEvent): CalendarDate {
  return end ?? addDays(start, duration ? Math.floor((startTime + duration - 1) / 1440) : 0);
}

export function readRow(row: EventRow): RowResult {
  try {
    return { ok: true, event: parse(row) };
  } catch (error) {
    if (error instanceof Unreadable) return { ok: false, error: error.message };
    throw error;
  }
}

/** The events, and what is wrong: a row left out, or one in a category that is not in the list. */
export function readRows(
  rows: readonly EventRow[],
  categories: readonly Category[] = [],
): { events: CalendarEvent[]; errors: RowError[] } {
  const byName = new Map<string, ShownCategory>(readCategories(categories).list.map((c) => [categoryKey(c.name), c]));
  const events: CalendarEvent[] = [];
  const errors: RowError[] = [];
  rows.forEach((row, index) => {
    const result = readRow(row);
    const report = (message: string) => errors.push({ number: index + 1, title: cell(row, 'title') ?? '', message });
    if (!result.ok) return report(result.error);
    const name = cell(row, 'category');
    const category = name ? byName.get(categoryKey(name)) : undefined;
    if (name && !category) report(`category "${name}" is not in the list, so it is shown grey`);
    events.push(category ? { ...result.event, colour: category.colour } : result.event);
  });
  return { events, errors };
}
