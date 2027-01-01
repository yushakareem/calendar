/** The event rules as the form sees them: fields in, a row or a message per field out. */
import { describe, expect, it } from 'vitest';
import { type FormFields, checkForm, emptyForm, formFromRow } from '../src/core/event-form';

const range = { firstYear: 2027, lastYear: 2028 };
const fields = (more: Partial<FormFields> = {}): FormFields => ({
  ...emptyForm(),
  title: 'Test: walk',
  startDate: '2027-03-11',
  ...more,
});
const errors = (more: Partial<FormFields>) => {
  const result = checkForm(fields(more), range);
  return result.ok ? {} : result.errors;
};
const values = (more: Partial<FormFields>) => {
  const result = checkForm(fields(more), range);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.values;
};

describe('the event form', () => {
  it('needs only a title and a start date, and makes an all-day event without a category of them', () => {
    expect(values({})).toEqual({
      title: 'Test: walk',
      start_date: '2027-03-11',
      end_date: '',
      start_time: '',
      duration: '',
      category: '',
    });
  });

  it('saves the chosen category by name', () => {
    expect(values({ category: 'Work' }).category).toBe('Work');
  });

  it('writes a duration in the standard form', () => {
    const at = { startTime: '14:20' };
    expect(values({ ...at, hours: '1', minutes: '30' }).duration).toBe('1h 30m');
    expect(values({ ...at, hours: '2' }).duration).toBe('2h');
    expect(values({ ...at, hours: '0', minutes: '45' }).duration).toBe('45m');
    expect(values({ ...at, minutes: '90' }).duration).toBe('90m');
  });

  it('leaves the start time and duration out when there is an end date', () => {
    expect(values({ endDate: '2027-03-12', startTime: '14:20', hours: '1' })).toMatchObject({
      end_date: '2027-03-12',
      start_time: '',
      duration: '',
    });
  });

  it('asks for everything that is missing at once', () => {
    expect(errors({ title: '  ', startDate: '' })).toEqual({
      title: 'Enter a title.',
      startDate: 'Choose a start date.',
    });
  });

  it('puts a message beside the field that is wrong, in plain words', () => {
    expect(errors({ endDate: '2027-03-10' })).toEqual({ endDate: 'The end date cannot be before the start date.' });
    expect(errors({ hours: '1' })).toEqual({ startTime: 'Add a start time, or clear the duration.' });
    const length = { duration: 'Enter a length from 1 minute to 168 hours, with minutes under 60 beside hours.' };
    expect(errors({ startTime: '09:00', hours: '1', minutes: '75' })).toEqual(length);
    expect(errors({ startTime: '09:00', hours: '0', minutes: '0' })).toEqual(length);
    expect(errors({ startTime: '09:00', hours: '1.5' })).toEqual(length);
    expect(errors({ startDate: '2027-02-30' })).toEqual({ startDate: 'Enter a date that exists.' });
  });

  it('explains that an event wholly outside the calendar would not be seen', () => {
    const message = 'The calendar shows 1 January 2027 to 31 December 2028, so this event would not be visible.';
    expect(errors({ startDate: '2026-12-31' })).toEqual({ startDate: message });
    expect(errors({ startDate: '2029-01-01' })).toEqual({ startDate: message });
    expect(errors({ startDate: '2026-12-01', endDate: '2026-12-31' })).toEqual({ startDate: message });
  });

  it('allows an event that is only partly inside the calendar', () => {
    expect(errors({ startDate: '2026-12-30', endDate: '2027-01-02' })).toEqual({});
    expect(errors({ startDate: '2026-12-31', startTime: '23:00', hours: '2' })).toEqual({});
  });

  it('shows a stored row in its fields', () => {
    const row = {
      id: 'a',
      start_date: '2027-01-12',
      start_time: '14:20',
      duration: '1 hr 30 mins',
      title: 'Test: dentist appointment',
      category: ' Work ',
      end_date: '-',
    };
    expect(formFromRow(row)).toEqual({
      title: 'Test: dentist appointment',
      startDate: '2027-01-12',
      endDate: '',
      startTime: '14:20',
      hours: '1',
      minutes: '30',
      category: 'Work',
    });
    expect(formFromRow({ start_date: '2027-01-12', title: 'Test: walk' })).toMatchObject({ category: '', hours: '' });
  });
});
