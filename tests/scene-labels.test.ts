import { describe, expect, it } from 'vitest';
import { dayOf, show } from './scene-helpers';

// A cell is 32 by 28 units: a phone's year view, a laptop's, a month and the deepest zoom.
const SCALES = [0.5, 0.85, 3, 45];

describe('date numbers', () => {
  it.each(SCALES)('keep a small gap from the left border of the cell (scale %s)', (scale) => {
    const { rect, label } = dayOf(show([], scale).month(2027, 1), 28);
    // Two digits are about 1.15 times as wide as the text is high.
    const left = label.x - (1.15 * label.size) / 2;
    expect(left - rect.x).toBeGreaterThanOrEqual(1);
  });

  it('make way for the full date at the deepest zoom', () => {
    const at = (scale: number) => dayOf(show([], scale).month(2027, 5), 13);
    expect(at(10).numberOpacity).toBe(1);
    expect(at(10).heading).toBeUndefined();
    expect(at(45).numberOpacity).toBe(0);
    expect(at(45).heading).toMatchObject({ opacity: 1, label: { text: 'Thursday 13 May 2027' } });
  });
});

describe('month titles and weekday headings', () => {
  it('stop growing with the zoom, and stay just above what they head', () => {
    const near = show([], 10).month(2027, 1);
    const nearer = show([], 45).month(2027, 1);
    for (const month of [near, nearer]) {
      expect(month.title.size).toBe(28);
      expect(month.title.y).toBeGreaterThan(month.box.y - 40);
      expect(month.title.y).toBeLessThan(month.box.y);
      expect(month.weekdays[0].size).toBe(15);
      expect(month.weekdays[0].y).toBeGreaterThan(month.days[0].rect.y - 20);
      expect(month.weekdays[0].y).toBeLessThan(month.days[0].rect.y);
    }
  });

  it('are unchanged while small', () => {
    const month = show([], 1).month(2027, 1);
    expect([month.title.size, month.weekdays[0].size]).toEqual([18, 12]);
    expect(month.box.y - month.title.y).toBeCloseTo(15);
    expect(month.days[0].rect.y - month.weekdays[0].y).toBeCloseTo(12);
  });
});
