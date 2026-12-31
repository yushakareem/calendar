import { describe, expect, it } from 'vitest';
import { hitTest } from '../src/core/scene';
import { type Row, dayOf, on, overlaps, rows, show } from './scene-helpers';

// Pixels per world unit. At YEAR a cell holds three rows.
const YEAR = 0.8;
const MONTH = 3;

const visits = (count: number) =>
  rows(...Array.from({ length: count }, (_, i): Row => ['2027-01-12', `Test: visit ${i}`, { start_time: `${8 + i}:00`.padStart(5, '0') }]));

const january = (list: ReturnType<typeof visits>, scale: number) => show(list, scale).month(2027, 1);
const more = (month: ReturnType<typeof january>, day: number) =>
  month.more.filter((m) => overlaps(m.rect, dayOf(month, day).rect));

describe('"+N more"', () => {
  it.each([YEAR, MONTH])('takes no row while every event fits (scale %s)', (scale) => {
    let count = 1;
    while (dayOf(january(visits(count + 1), scale), 12).hidden === 0) count++;
    const full = january(visits(count), scale);
    expect(on(full, 12)).toHaveLength(count);
    expect(full.more).toEqual([]);

    // One too many: the label needs a row, so two are hidden.
    const over = january(visits(count + 1), scale);
    expect(on(over, 12)).toHaveLength(count - 1);
    expect(dayOf(over, 12).hidden).toBe(2);
    expect(more(over, 12).map((m) => m.text)).toEqual(['+2 more']);
  });

  it('counts every hidden event, in a row clear of the ones shown', () => {
    const month = january(visits(12), MONTH);
    const [label] = more(month, 12);
    expect(label.text).toBe(`+${12 - on(month, 12).length} more`);
    for (const piece of on(month, 12)) expect(overlaps(piece.rect, label.rect)).toBe(false);
    const cell = dayOf(month, 12).rect;
    expect(label.rect.y + label.rect.height).toBeLessThanOrEqual(cell.y + cell.height);
  });

  it('is a small mark without words at year view, and words closer in', () => {
    expect(more(january(visits(12), YEAR), 12)[0].textOpacity).toBe(0);
    expect(more(january(visits(12), MONTH), 12)[0].textOpacity).toBe(1);
  });

  it('interrupts a bar only on the crowded day', () => {
    // Three bars fill the three rows at year view; the 12th also has a visit.
    const bar = (i: number): Row => ['2027-01-11', `Test: trip ${i}`, { end_date: '2027-01-13' }];
    const month = january(rows(bar(0), bar(1), bar(2), ['2027-01-12', 'Test: visit']), YEAR);
    expect([11, 12, 13].map((d) => on(month, d).length)).toEqual([3, 2, 3]);
    expect([11, 12, 13].map((d) => dayOf(month, d).hidden)).toEqual([0, 2, 0]);
  });

  it('is under the pointer as its day, not as an event', () => {
    const list = visits(12);
    const { scene, month } = show(list, MONTH);
    const [label] = more(month(2027, 1), 12);
    const hit = hitTest(scene, { x: label.rect.x + 2, y: label.rect.y + label.rect.height / 2 });
    expect(hit).toEqual({ year: 2027, month: 1, date: { year: 2027, month: 1, day: 12 } });
  });
});
