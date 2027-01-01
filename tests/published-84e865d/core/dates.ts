/** A calendar day with no time or time zone. `month` is 1 to 12. */
export interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

const utc = (year: number, month: number, day: number) => new Date(Date.UTC(year, month - 1, day));

/** 0 for Monday to 6 for Sunday. */
export function weekdayIndex({ year, month, day }: CalendarDate): number {
  return (utc(year, month, day).getUTCDay() + 6) % 7;
}

/** The date `count` days after `date` (before it, if negative). */
export function addDays({ year, month, day }: CalendarDate, count: number): CalendarDate {
  const moved = utc(year, month, day + count);
  return { year: moved.getUTCFullYear(), month: moved.getUTCMonth() + 1, day: moved.getUTCDate() };
}

export function isSameDate(a: CalendarDate, b: CalendarDate): boolean {
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

/** Days since 1 January 1970, for comparing dates and counting between them. */
export function dayNumber({ year, month, day }: CalendarDate): number {
  return utc(year, month, day).getTime() / 86_400_000;
}
