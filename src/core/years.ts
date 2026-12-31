/** Which of the calendar's years is shown. */
import type { YearRange } from './config';
import { type EventRow, lastDate, readRow } from './events';

/** The year, or the nearest one in the range. */
export function nearestYear({ firstYear, lastYear }: YearRange, year: number): number {
  return Math.min(Math.max(year, firstYear), lastYear);
}

/** The year to show once an event is saved: the one shown, if the event is in it. */
export function yearAfterSaving(range: YearRange, shown: number, row: EventRow): number {
  const result = readRow(row);
  if (!result.ok) return shown;
  const { start } = result.event;
  if (start.year <= shown && shown <= lastDate(result.event).year) return shown;
  return nearestYear(range, start.year);
}
