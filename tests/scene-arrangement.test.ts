/** One year, arranged by the shape of the window: a year and a window give what is shown. */
import { describe, expect, it } from 'vitest';
import { createCamera } from '../src/core/camera';
import { readRows } from '../src/core/events';
import { arrangementFor } from '../src/core/layout';
import { buildScene, openingView } from '../src/core/scene';
import type { Viewport } from '../src/core/view';

const range = { firstYear: 2027, lastYear: 2028 };
const today = { year: 2027, month: 3, day: 10 };
/** Room for the year control above and the buttons below. */
const insets = { top: 56, right: 0, bottom: 60, left: 0 };
const shaped = (width: number, height: number): Viewport => ({ width, height, insets });

function opened(viewport: Viewport, year = 2027) {
  const arrangement = arrangementFor(viewport);
  const view = openingView(arrangement, viewport);
  return buildScene({ year, arrangement, today, view, viewport });
}

/** How many months sit in each row, top to bottom. */
function rowsOf({ months }: ReturnType<typeof opened>) {
  const rows = new Map<number, number>();
  for (const { box } of months) rows.set(box.y, (rows.get(box.y) ?? 0) + 1);
  return [...rows.values()];
}

describe('one year on the surface', () => {
  it.each([2027, 2028])('shows the twelve months of %s and no other', (year) => {
    const { months } = opened(shaped(1440, 800), year);
    expect(months.map((m) => m.title.text)).toHaveLength(12);
    expect(new Set(months.map((m) => m.year))).toEqual(new Set([year]));
    expect(months[0].title.text).toBe(`January ${year}`);
  });
});

describe('the arrangement follows the shape of the window', () => {
  it.each([
    [1440, 800],
    [1180, 820],
    [844, 340],
    [1920, 1080],
  ])('has two rows of six months at %d x %d', (width, height) => {
    expect(rowsOf(opened(shaped(width, height)))).toEqual([6, 6]);
  });

  it.each([
    [390, 700],
    [820, 1180],
  ])('has four rows of three months at %d x %d', (width, height) => {
    expect(rowsOf(opened(shaped(width, height)))).toEqual([3, 3, 3, 3]);
  });

  it.each([
    [1440, 800],
    [1180, 820],
    [844, 340],
    [1920, 1080],
    [390, 700],
    [820, 1180],
  ])('keeps every month and title clear of the room kept at %d x %d', (width, height) => {
    const { months } = opened(shaped(width, height));
    for (const { area, title } of months) {
      expect(area.x).toBeGreaterThanOrEqual(0);
      expect(area.x + area.width).toBeLessThanOrEqual(width);
      expect(title.y - title.size / 2).toBeGreaterThanOrEqual(insets.top);
      expect(area.y + area.height).toBeLessThanOrEqual(height - insets.bottom);
    }
  });

  const cellShape = (viewport: Viewport) => {
    const { width, height } = opened(viewport).months[0].days[0].rect;
    return height / width;
  };

  it('keeps the proportions of a day in a tall window', () => {
    expect(cellShape(shaped(390, 700))).toBeCloseTo(28 / 32);
    expect(cellShape(shaped(820, 1180))).toBeCloseTo(28 / 32);
  });

  it('makes the days of a wide window taller, to use its height', () => {
    expect(cellShape(shaped(1440, 800))).toBeGreaterThan(1.3);
    const { months } = opened(shaped(1440, 800));
    const bottom = Math.max(...months.map((m) => m.area.y + m.area.height));
    expect(bottom - months[0].area.y).toBeGreaterThan(0.95 * (800 - insets.top - insets.bottom));
  });

  it('stops making them taller at one and a half times their width', () => {
    expect(cellShape(shaped(1180, 820))).toBeCloseTo(1.5);
    expect(cellShape(shaped(1920, 1080))).toBeCloseTo(1.5);
    expect(cellShape({ width: 3000, height: 2900 })).toBeCloseTo(1.5);
  });

  it('does not make them shorter in a short window', () => {
    expect(cellShape(shaped(844, 340))).toBeCloseTo(28 / 32);
  });

  it('does not flicker around the square', () => {
    const wide = arrangementFor({ width: 1000, height: 900 });
    const tall = arrangementFor({ width: 900, height: 1000 });
    const nearly = (width: number, before: typeof wide) => arrangementFor({ width, height: 1000 }, before).monthsPerRow;
    expect([nearly(1020, tall), nearly(980, wide)]).toEqual([3, 6]);
    expect([nearly(1080, tall), nearly(920, wide)]).toEqual([6, 3]);
  });
});

describe('event titles in a wide window', () => {
  const events = readRows([{ id: 'a', title: 'Test: walk', start_date: '2027-03-10' }]).events;

  /** The event's title, if it has one, in March or in the whole year of a window. */
  function titleOn(viewport: Viewport, look: 'year' | 'month') {
    const camera = createCamera({ range, today, viewport, reducedMotion: () => true });
    if (look === 'month') camera.showMonth(3, 0);
    const { year, arrangement, view } = camera;
    const { months } = buildScene({ year, arrangement, today, view, viewport, events });
    return months.find((m) => m.month === 3)!.events[0].title;
  }

  it.each([
    [1440, 800],
    [1180, 820],
    [1920, 1080],
  ])('can be read in the month view at %d x %d', (width, height) => {
    expect(titleOn(shaped(width, height), 'month')?.opacity).toBeGreaterThan(0.9);
    expect(titleOn(shaped(width, height), 'month')?.size).toBeGreaterThanOrEqual(9);
  });

  it('are still only marks in the year view', () => {
    expect(titleOn(shaped(1920, 1080), 'year')).toBeUndefined();
  });
});
