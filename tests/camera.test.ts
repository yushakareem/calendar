import { describe, expect, it } from 'vitest';
import { createCamera } from '../src/core/camera';
import { arrangementFor } from '../src/core/layout';
import { buildScene, hitTest, openingView } from '../src/core/scene';
import type { View, Viewport } from '../src/core/view';

const range = { firstYear: 2027, lastYear: 2028 };
const today = { year: 2027, month: 3, day: 10 };
const laptop = { width: 1440, height: 800 };
const phone = { width: 390, height: 700 };

const camera = (viewport: Viewport = laptop) => createCamera({ range, today, viewport });
type Camera = ReturnType<typeof camera>;
const worldAt = (view: View, p: { x: number; y: number }) => ({ x: view.x + p.x / view.scale, y: view.y + p.y / view.scale });
const scene = ({ year, arrangement, view }: Camera) => buildScene({ year, arrangement, today, view });
/** The whole of the camera's year, as it is first shown. */
const whole = (viewport: Viewport) => openingView(arrangementFor(viewport), viewport);

/** Some of a month box is on screen. */
const calendarInSight = (c: Camera, viewport: Viewport) =>
  scene(c).months.some(
    ({ box }) => box.x < viewport.width && box.y < viewport.height && box.x + box.width > 0 && box.y + box.height > 0,
  );

describe('zooming and dragging', () => {
  it('starts on the whole of the current year', () => {
    const c = camera();
    expect(c.year).toBe(2027);
    expect(c.view).toEqual(whole(laptop));
  });

  it('keeps the point under the pointer in place while zooming', () => {
    const c = camera();
    const pointer = { x: 600, y: 300 };
    const before = worldAt(c.view, pointer);
    const scale = c.view.scale;
    c.pinch(pointer, pointer, 3);
    expect(c.view.scale).toBeCloseTo(scale * 3);
    expect(worldAt(c.view, pointer).x).toBeCloseTo(before.x);
    expect(worldAt(c.view, pointer).y).toBeCloseTo(before.y);
  });

  it('moves the surface with the drag', () => {
    const c = camera();
    const start = worldAt(c.view, { x: 500, y: 400 });
    c.drag(40, -25);
    expect(worldAt(c.view, { x: 540, y: 375 }).x).toBeCloseTo(start.x);
    expect(worldAt(c.view, { x: 540, y: 375 }).y).toBeCloseTo(start.y);
  });

  it('carries the pinched point along with the fingers', () => {
    const c = camera();
    const start = worldAt(c.view, { x: 500, y: 400 });
    c.pinch({ x: 500, y: 400 }, { x: 520, y: 390 }, 2);
    expect(worldAt(c.view, { x: 520, y: 390 }).x).toBeCloseTo(start.x);
    expect(worldAt(c.view, { x: 520, y: 390 }).y).toBeCloseTo(start.y);
  });
});

describe('limits', () => {
  // A narrow phone goes further, so that the hours have room.
  it.each([laptop, phone])('lets one day fill a $width x $height screen, and shows its hours', (viewport) => {
    const c = camera(viewport);
    const middle = { x: viewport.width / 2, y: viewport.height / 2 };
    c.pinch(middle, middle, 1e6);
    const [day] = scene(c).months[0].days;
    expect(day.rect.width).toBeGreaterThanOrEqual(viewport.width - 0.001);
    expect(day.rect.height).toBeGreaterThanOrEqual(viewport.height - 0.001);
    expect(day.rect.height).toBeGreaterThanOrEqual(840 - 0.001);
  });

  it.each([laptop, phone])('zooms out no further than the whole year on $width x $height', (viewport) => {
    const c = camera(viewport);
    const middle = { x: viewport.width / 2, y: viewport.height / 2 };
    c.pinch(middle, middle, 1e-6);
    const boxes = scene(c).months.map((m) => m.box);
    const bottom = Math.max(...boxes.map((b) => b.y + b.height));
    const right = Math.max(...boxes.map((b) => b.x + b.width));
    const widthUsed = (right - Math.min(...boxes.map((b) => b.x))) / viewport.width;
    const heightUsed = (bottom - Math.min(...boxes.map((b) => b.y))) / viewport.height;
    expect(Math.max(widthUsed, heightUsed)).toBeGreaterThan(0.9);
    expect(Math.max(widthUsed, heightUsed)).toBeLessThanOrEqual(1);
  });

  it.each([
    [1e6, 1e6],
    [-1e6, -1e6],
    [1e6, -1e6],
    [-1e6, 1e6],
  ])('cannot be dragged out of sight (%d, %d)', (dx, dy) => {
    const c = camera();
    c.drag(dx, dy);
    expect(calendarInSight(c, laptop)).toBe(true);
  });

  it('cannot be lost by zooming into the blank margin', () => {
    const c = camera();
    c.pinch({ x: 0, y: 0 }, { x: 0, y: 0 }, 50);
    expect(calendarInSight(c, laptop)).toBe(true);
  });
});

const monthOf = (c: Camera, month: number) => scene(c).months.find((s) => s.month === month)!;

/** The month is wholly on screen, centred, and fills one direction of it. */
function expectShowsMonth(c: Camera, viewport: Viewport, year: number, month: number) {
  expect(c.year).toBe(year);
  const { area } = monthOf(c, month);
  expect(area.x).toBeGreaterThanOrEqual(0);
  expect(area.y).toBeGreaterThanOrEqual(0);
  expect(area.x + area.width).toBeLessThanOrEqual(viewport.width);
  expect(area.y + area.height).toBeLessThanOrEqual(viewport.height);
  expect(area.x + area.width / 2).toBeCloseTo(viewport.width / 2);
  expect(area.y + area.height / 2).toBeCloseTo(viewport.height / 2);
  expect(Math.max(area.width / viewport.width, area.height / viewport.height)).toBeGreaterThan(0.9);
}

/** Runs any animation to its end. */
const settle = (c: Camera) => c.tick(1e9);

describe('moving to a month', () => {
  it('travels there smoothly', () => {
    const c = camera();
    const start = c.view;
    c.showMonth(11, 1000);
    expect(c.view).toEqual(start);
    expect(c.tick(1100)).toBe(true);
    const early = c.view;
    expect(early.scale).toBeGreaterThan(start.scale);
    expect(c.tick(1200)).toBe(true);
    expect(c.view.scale).toBeGreaterThan(early.scale);
    expect(c.tick(2000)).toBe(false);
    expect(c.view.scale).toBeGreaterThan(early.scale);
    expectShowsMonth(c, laptop, 2027, 11);
  });

  it('jumps there when the user prefers reduced motion', () => {
    const c = createCamera({ range, today, viewport: phone, reducedMotion: () => true });
    c.showMonth(7, 0);
    expect(c.moving).toBe(false);
    expectShowsMonth(c, phone, 2027, 7);
  });

  it('stops where it is when the user takes hold', () => {
    const c = camera();
    c.showMonth(11, 0);
    c.tick(100);
    const held = c.view;
    c.stop();
    expect(c.tick(1000)).toBe(false);
    expect(c.view).toEqual(held);
  });

  it('keeps below the room kept at the top, and may use the bottom', () => {
    const viewport = { width: 844, height: 340, insets: { top: 56, right: 0, bottom: 60, left: 0 } };
    const c = createCamera({ range, today, viewport, reducedMotion: () => true });
    c.showMonth(5, 0);
    const { area } = monthOf(c, 5);
    expect(area.y).toBeGreaterThanOrEqual(56);
    expect(area.y + area.height).toBeCloseTo(340 - 8);
  });

  it.each([
    ['today, inside the range', { year: 2028, month: 5, day: 4 }, 2028, 5],
    ['the first month, before the range', { year: 2026, month: 12, day: 31 }, 2027, 1],
    ['the last month, after the range', { year: 2031, month: 2, day: 1 }, 2028, 12],
  ])('"Today" shows %s', (_name, date, year, month) => {
    const c = camera();
    c.showDate(date, 0);
    settle(c);
    expectShowsMonth(c, laptop, year, month);
  });
});

describe('the year shown', () => {
  it('is the current one, or the nearest in the range', () => {
    const at = (year: number) => createCamera({ range, today: { year, month: 6, day: 1 }, viewport: laptop }).year;
    expect([2026, 2028, 2031].map(at)).toEqual([2027, 2028, 2028]);
  });

  it('changes to another, shown whole, and stops at the ends of the range', () => {
    const c = camera();
    c.showMonth(3, 0);
    settle(c);
    c.showYear(2028);
    expect(c.year).toBe(2028);
    expect(c.view).toEqual(whole(laptop));
    c.showYear(2029);
    expect(c.year).toBe(2028);
    c.showYear(2000);
    expect(c.year).toBe(2027);
  });

  it('follows the year range it is given', () => {
    const c = createCamera({ range: { firstYear: 2027, lastYear: 2030 }, today, viewport: laptop });
    c.showYear(2030);
    expect(c.year).toBe(2030);
  });

  it('stays as chosen when the window changes', () => {
    const c = camera();
    c.showYear(2028);
    c.resize(phone, today);
    expect(c.year).toBe(2028);
    expect(c.view).toEqual(whole(phone));
  });
});

describe('zooming with the wheel', () => {
  const pointer = { x: 600, y: 300 };

  it('eases towards the zoom, keeping the point under the pointer in place', () => {
    const c = camera();
    const before = worldAt(c.view, pointer);
    const scale = c.view.scale;
    c.wheelZoom(pointer, 2, 0);
    expect(c.tick(16)).toBe(true);
    expect(c.view.scale).toBeGreaterThan(scale);
    expect(c.view.scale).toBeLessThan(scale * 2);
    expect(worldAt(c.view, pointer).x).toBeCloseTo(before.x);
    expect(c.tick(1000)).toBe(false);
    expect(c.view.scale).toBeCloseTo(scale * 2);
    expect(worldAt(c.view, pointer).y).toBeCloseTo(before.y);
  });

  it('adds up successive turns', () => {
    const c = camera();
    const scale = c.view.scale;
    c.wheelZoom(pointer, 2, 0);
    c.wheelZoom(pointer, 1.5, 1);
    settle(c);
    expect(c.view.scale).toBeCloseTo(scale * 3);
  });

  it('turns back at once when the wheel is reversed', () => {
    const c = camera();
    c.wheelZoom(pointer, 4, 0);
    c.tick(16);
    const reached = c.view.scale;
    c.wheelZoom(pointer, 0.8, 16);
    c.tick(32);
    expect(c.view.scale).toBeLessThan(reached);
  });

  it('is not disturbed by a sideways scroll, which zooms by nothing', () => {
    const c = camera();
    const scale = c.view.scale;
    c.wheelZoom(pointer, 2, 0);
    c.wheelZoom(pointer, 1, 1);
    settle(c);
    expect(c.view.scale).toBeCloseTo(scale * 2);
  });

  it('comes to rest at the limit', () => {
    const c = camera();
    c.wheelZoom(pointer, 1e9, 0);
    c.tick(5000);
    expect(c.tick(5016)).toBe(false);
  });

  it('applies at once when the user prefers reduced motion', () => {
    const c = createCamera({ range, today, viewport: laptop, reducedMotion: () => true });
    const scale = c.view.scale;
    c.wheelZoom(pointer, 2, 0);
    expect(c.view.scale).toBeCloseTo(scale * 2);
  });
});

describe('when the window changes size', () => {
  const upright = { width: 390, height: 844 };
  const sideways = { width: 844, height: 390 };
  const tablet = { width: 820, height: 1180 };
  const tabletSideways = { width: 1180, height: 820 };
  const rotations = [
    [upright, sideways],
    [sideways, upright],
    [tablet, tabletSideways],
    [tabletSideways, tablet],
  ];

  it.each(rotations)('shows the whole year afresh if the user has not zoomed (%o)', (from, to) => {
    const c = camera(from);
    c.resize(to, today);
    expect(c.view).toEqual(whole(to));
  });

  it('counts a drag of the whole year as not zoomed', () => {
    const c = camera(upright);
    c.drag(30, 30);
    c.resize(sideways, today);
    expect(c.view).toEqual(whole(sideways));
  });

  it('moves to the new year if it has begun and the user has not chosen one', () => {
    const c = camera();
    c.resize(laptop, { year: 2028, month: 1, day: 1 });
    expect(c.year).toBe(2028);
  });

  it.each(rotations)('keeps the month in view (%o)', (from, to) => {
    const c = createCamera({ range, today, viewport: from, reducedMotion: () => true });
    c.showMonth(8, 0);
    c.resize(to, today);
    expectShowsMonth(c, to, 2027, 8);
  });

  /** What is under the middle of the screen. */
  const middle = (c: Camera, { width, height }: Viewport) =>
    hitTest(scene(c), { x: width / 2, y: height / 2 })!;

  it.each(rotations)('keeps the day in view, with all its hours, when zoomed in on it (%o)', (from, to) => {
    const c = createCamera({ range, today, viewport: from, reducedMotion: () => true });
    c.showMonth(10, 0);
    // Onto 14 October, then as close as the screen goes.
    const cell = monthOf(c, 10).days.find((d) => d.inMonth && d.date.day === 14)!.rect;
    const at = { x: cell.x + cell.width / 2, y: cell.y + cell.height / 2 };
    c.pinch(at, { x: from.width / 2, y: from.height / 2 }, 1e6);
    c.resize(to, today);
    expect(middle(c, to).date).toEqual({ year: 2027, month: 10, day: 14 });
    const day = monthOf(c, 10).days.find((d) => d.inMonth && d.date.day === 14)!;
    expect(day.timeline?.opacity).toBe(1);
    // And back again.
    c.resize(from, today);
    expect(middle(c, from).date).toEqual({ year: 2027, month: 10, day: 14 });
  });

  it('keeps the place and size of what was in view while the arrangement is the same', () => {
    const c = camera(laptop);
    c.showMonth(8, 0);
    settle(c);
    c.drag(40, 25);
    const { days } = monthOf(c, 8);
    const before = days.map((d) => d.rect);
    const scale = c.view.scale;
    // A little narrower: nothing changes but where the middle is.
    c.resize({ width: 1400, height: 800 }, today);
    expect(c.view.scale).toBeCloseTo(scale);
    expect(monthOf(c, 8).days[0].rect.x).toBeCloseTo(before[0].x - 20);
    expect(monthOf(c, 8).days[0].rect.y).toBeCloseTo(before[0].y);
  });

  it('still arrives at the month when rotated on the way', () => {
    const c = camera(upright);
    c.showMonth(8, 0);
    c.tick(100);
    c.resize(sideways, today);
    settle(c);
    expectShowsMonth(c, sideways, 2027, 8);
  });

  it('ignores a window with no size', () => {
    const c = camera();
    c.drag(50, 50);
    const view = c.view;
    c.resize({ width: 0, height: 0 }, today);
    expect(c.view).toEqual(view);
  });
});

describe('taps around a move', () => {
  it('are not taken during it, nor just after it arrives', () => {
    const c = camera();
    expect(c.ignoresTaps(0)).toBe(false);
    c.showMonth(11, 1000);
    expect(c.flying).toBe(true);
    expect(c.ignoresTaps(1100)).toBe(true);
    c.tick(1500);
    expect(c.flying).toBe(false);
    expect(c.ignoresTaps(1550)).toBe(true);
    expect(c.ignoresTaps(1800)).toBe(false);
  });

  it('are not taken just after a jump, for those who prefer reduced motion', () => {
    const c = createCamera({ range, today, viewport: laptop, reducedMotion: () => true });
    c.showWholeYear(1000);
    expect(c.ignoresTaps(1100)).toBe(true);
    expect(c.ignoresTaps(1300)).toBe(false);
  });

  it('are taken again once the user has stopped the move', () => {
    const c = camera();
    c.showMonth(11, 1000);
    c.tick(1100);
    c.drag(10, 10);
    expect(c.ignoresTaps(1120)).toBe(false);
  });
});

describe('going back to the whole year', () => {
  it('travels there smoothly', () => {
    const c = camera();
    c.showMonth(11, 0);
    settle(c);
    const from = c.view;
    c.showWholeYear(2000);
    expect(c.view).toEqual(from);
    expect(c.tick(2200)).toBe(true);
    expect(c.view.scale).toBeLessThan(from.scale);
    c.tick(3000);
    expect(c.view).toEqual(whole(laptop));
  });
});
