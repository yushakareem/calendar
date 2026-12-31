import { describe, expect, it } from 'vitest';
import { buildScene, hitTest, openingView } from '../src/core/scene';

const today = { year: 2027, month: 3, day: 10 };
const view = { x: 0, y: 0, scale: 1 };
const arrangement = { monthsPerRow: 3, cellHeight: 28 } as const;
const scene = (year = 2027) => buildScene({ year, arrangement, today, view });
const month = (year: number, m: number) => scene(year).months.find((s) => s.month === m)!;

describe('months on the surface', () => {
  it('shows the months of one year, titled', () => {
    const { months } = scene(2028);
    expect(months).toHaveLength(12);
    expect(months[0].title.text).toBe('January 2028');
    expect(months[11].title.text).toBe('December 2028');
  });

  it('puts each title above its box', () => {
    const jan = month(2027, 1);
    expect(jan.title.y).toBeLessThan(jan.box.y);
  });
});

// Day numbers row by row; neighbouring-month days are in brackets.
const grid = (year: number, m: number) => {
  const cells = month(year, m).days.map((d) => (d.inMonth ? `${d.date.day}` : `(${d.date.day})`));
  return [0, 1, 2, 3, 4, 5].map((w) => cells.slice(w * 7, w * 7 + 7).join(' '));
};

describe('days in a month', () => {
  it('heads the columns Monday to Sunday', () => {
    expect(month(2027, 1).weekdays.map((w) => w.text)).toEqual(['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']);
  });

  it('lays out January 2027, which starts on a Friday', () => {
    expect(grid(2027, 1)).toEqual([
      '(28) (29) (30) (31) 1 2 3',
      '4 5 6 7 8 9 10',
      '11 12 13 14 15 16 17',
      '18 19 20 21 22 23 24',
      '25 26 27 28 29 30 31',
      '(1) (2) (3) (4) (5) (6) (7)',
    ]);
  });

  it('gives February 2028 its 29 days, starting on a Tuesday', () => {
    expect(grid(2028, 2).slice(0, 5)).toEqual([
      '(31) 1 2 3 4 5 6',
      '7 8 9 10 11 12 13',
      '14 15 16 17 18 19 20',
      '21 22 23 24 25 26 27',
      '28 29 (1) (2) (3) (4) (5)',
    ]);
  });

  it('starts February 2027 on a Monday with no leading days', () => {
    expect(grid(2027, 2)[0]).toBe('1 2 3 4 5 6 7');
  });

  it('lays the cells out in a 7 by 6 grid inside the box, under the weekday headings', () => {
    const { box, days, weekdays } = month(2027, 5);
    expect(days[1].rect.x).toBeGreaterThan(days[0].rect.x);
    expect(days[7].rect.x).toBe(days[0].rect.x);
    expect(days[7].rect.y).toBeGreaterThan(days[0].rect.y);
    expect(weekdays[0].y).toBeLessThan(days[0].rect.y);
    expect(weekdays[0].y).toBeGreaterThan(box.y);
    const last = days[41].rect;
    expect(last.x + last.width).toBeLessThanOrEqual(box.x + box.width);
    expect(last.y + last.height).toBeLessThanOrEqual(box.y + box.height);
  });

  it('marks today once, in its own month', () => {
    const marked = scene().months.flatMap((m) => m.days.filter((d) => d.isToday).map((d) => [m.month, d.date]));
    expect(marked).toEqual([[3, today]]);
    // 1 April is also a grey neighbour in March.
    const onBoundary = buildScene({ year: 2027, arrangement, today: { year: 2027, month: 4, day: 1 }, view });
    expect(onBoundary.months.filter((m) => m.days.some((d) => d.isToday)).map((m) => m.month)).toEqual([4]);
  });
});

describe('opening view', () => {
  it('gives a usable view for a window with no size', () => {
    expect(openingView(arrangement, { width: 0, height: 0 }).scale).toBeGreaterThan(0);
  });
});

describe('what is under a point', () => {
  const view = { x: 100, y: 50, scale: 2 };
  const zoomed = buildScene({ year: 2027, arrangement, today, view });
  const may = zoomed.months.find((m) => m.month === 5)!;
  const centre = (r: { x: number; y: number; width: number; height: number }) => ({
    x: r.x + r.width / 2,
    y: r.y + r.height / 2,
  });

  it('finds the month and day', () => {
    // 1 May 2027 is a Saturday.
    expect(hitTest(zoomed, centre(may.days[5].rect))).toEqual({
      year: 2027,
      month: 5,
      date: { year: 2027, month: 5, day: 1 },
    });
  });

  it('finds only the month on a greyed day, a heading or the title', () => {
    for (const point of [centre(may.days[0].rect), may.weekdays[0], may.title]) {
      expect(hitTest(zoomed, point)).toEqual({ year: 2027, month: 5 });
    }
  });

  it('finds nothing between months', () => {
    expect(hitTest(zoomed, { x: may.box.x - 1, y: may.box.y + 10 })).toBeUndefined();
  });
});
