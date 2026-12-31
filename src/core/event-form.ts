/** The event form's fields, and the event rules as a form user meets them. No DOM. */
import type { YearRange } from './config';
import { addDays, dayNumber } from './dates';
import { type CalendarEvent, type EventColour, type EventRow, readRow } from './events';
import type { EventValues } from './store';

/** What the form holds, as its inputs give it: '' for nothing. */
export interface FormFields {
  title: string;
  startDate: string;
  endDate: string;
  startTime: string;
  hours: string;
  minutes: string;
  colour: EventColour;
}

export type FormField = 'title' | 'startDate' | 'endDate' | 'startTime' | 'duration';
export type FormErrors = Partial<Record<FormField, string>>;
export type FormResult = { ok: true; values: EventValues } | { ok: false; errors: FormErrors };

export function emptyForm(startDate = ''): FormFields {
  return { title: '', startDate, endDate: '', startTime: '', hours: '', minutes: '', colour: 'blue' };
}

/** The fields for a row that the event rules can read. */
export function formFromRow(row: EventRow): FormFields {
  const result = readRow(row);
  if (!result.ok) return emptyForm();
  const { title, start, end, startTime, duration, color } = result.event;
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = ({ year, month, day }: CalendarEvent['start']) => `${year}-${pad(month)}-${pad(day)}`;
  return {
    title,
    startDate: date(start),
    endDate: end ? date(end) : '',
    startTime: startTime === undefined ? '' : `${pad(Math.floor(startTime / 60))}:${pad(startTime % 60)}`,
    hours: duration && duration >= 60 ? `${Math.floor(duration / 60)}` : '',
    minutes: duration && duration % 60 ? `${duration % 60}` : '',
    colour: color,
  };
}

/** "1h 30m"; zero parts are left out, unless there is nothing else to reject. */
function durationText(hours: string, minutes: string): string {
  const parts = [
    [hours.trim(), 'h'],
    [minutes.trim(), 'm'],
  ].filter(([amount]) => amount !== '');
  const counted = parts.filter(([amount]) => Number(amount) !== 0);
  return (counted.length ? counted : parts).map((part) => part.join('')).join(' ');
}

/** Which field each of the event rules' messages is about, and what to say there. */
const WORDING: [rule: RegExp, field: FormField, message: string][] = [
  [/^title is missing/, 'title', 'Enter a title.'],
  [/^start_date is missing/, 'startDate', 'Choose a start date.'],
  [/^start_date "/, 'startDate', 'Enter a date that exists.'],
  [/^end_date "/, 'endDate', 'Enter a date that exists.'],
  [/^end_date is before/, 'endDate', 'The end date cannot be before the start date.'],
  [/^start_time "/, 'startTime', 'Enter a time such as 14:20.'],
  [/^duration needs/, 'startTime', 'Add a start time, or clear the duration.'],
  [/^duration "/, 'duration', 'Enter a length from 1 minute to 168 hours, with minutes under 60 beside hours.'],
];

/** Values that the rules accept, to stand in for a wrong one and find what else is wrong. */
const STAND_IN: Record<FormField, EventValues> = {
  title: { title: 'x' },
  startDate: { start_date: '1000-01-01' },
  endDate: { end_date: '' },
  startTime: { start_time: '00:00' },
  duration: { duration: '' },
};

function outsideRange({ start, end, startTime = 0, duration = 0 }: CalendarEvent, range: YearRange): boolean {
  const first = dayNumber({ year: range.firstYear, month: 1, day: 1 });
  const last = dayNumber({ year: range.lastYear, month: 12, day: 31 });
  const final = end ?? addDays(start, Math.max(0, Math.floor((startTime + duration - 1) / 1440)));
  return dayNumber(start) > last || dayNumber(final) < first;
}

export function checkForm(fields: FormFields, range: YearRange): FormResult {
  const timed = !fields.endDate;
  const values: EventValues = {
    title: fields.title.trim(),
    start_date: fields.startDate,
    end_date: fields.endDate,
    start_time: timed ? fields.startTime : '',
    duration: timed ? durationText(fields.hours, fields.minutes) : '',
    color: fields.colour,
  };

  const errors: FormErrors = {};
  let trial: EventValues = values;
  for (;;) {
    // The rules stop at the first fault.
    const result = readRow(trial);
    if (result.ok) {
      if (Object.keys(errors).length) return { ok: false, errors };
      if (!outsideRange(result.event, range)) return { ok: true, values };
      const span = `1 January ${range.firstYear} to 31 December ${range.lastYear}`;
      return { ok: false, errors: { startDate: `The calendar shows ${span}, so this event would not be visible.` } };
    }
    const found = WORDING.find(([rule]) => rule.test(result.error));
    // A message this does not know, or met twice, is shown as it is.
    if (!found || errors[found[1]]) return { ok: false, errors: { title: result.error, ...errors } };
    const [, field, message] = found;
    errors[field] = message;
    trial = { ...trial, ...STAND_IN[field] };
  }
}
