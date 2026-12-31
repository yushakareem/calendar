/** Which year is shown, for today and after an event is saved. */
import { describe, expect, it } from 'vitest';
import { nearestYear, yearAfterSaving } from '../src/core/years';

const range = { firstYear: 2027, lastYear: 2028 };
const saved = (start_date: string, more = {}) => ({ id: 'a', title: 'Test: a', start_date, ...more });

describe('the year after saving an event', () => {
  it("moves to the event's year", () => {
    expect(yearAfterSaving(range, 2027, saved('2028-05-04'))).toBe(2028);
    expect(yearAfterSaving(range, 2028, saved('2027-05-04'))).toBe(2027);
  });

  it('stays where the event already shows, on either side of New Year', () => {
    const holiday = saved('2027-12-30', { end_date: '2028-01-02' });
    expect(yearAfterSaving(range, 2027, holiday)).toBe(2027);
    expect(yearAfterSaving(range, 2028, holiday)).toBe(2028);
    const night = saved('2027-12-31', { start_time: '23:00', duration: '2h' });
    expect(yearAfterSaving(range, 2028, night)).toBe(2028);
  });

  it('goes no further than the range', () => {
    expect(yearAfterSaving(range, 2028, saved('2026-12-30', { end_date: '2027-01-02' }))).toBe(2027);
  });

  it('stays for a row that cannot be read', () => {
    expect(yearAfterSaving(range, 2027, saved('someday'))).toBe(2027);
  });
});

describe('the nearest year', () => {
  it('is within the range', () => {
    expect([2020, 2027, 2028, 2040].map((year) => nearestYear(range, year))).toEqual([2027, 2027, 2028, 2028]);
  });
});
