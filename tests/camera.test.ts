import { describe, expect, it } from 'vitest';
import { createCamera } from '../src/core/camera';
import { buildScene, openingView } from '../src/core/scene';
import type { View, Viewport } from '../src/core/view';

const range = { firstYear: 2027, lastYear: 2028 };
const today = { year: 2027, month: 3, day: 10 };
const laptop = { width: 1440, height: 800 };
const phone = { width: 390, height: 700 };

const camera = (viewport: Viewport = laptop) => createCamera({ range, today, viewport });
const worldAt = (view: View, p: { x: number; y: number }) => ({ x: view.x + p.x / view.scale, y: view.y + p.y / view.scale });
const scene = (view: View) => buildScene({ range, today, view });

/** Some of a month box is on screen. */
const calendarInSight = (view: View, viewport: Viewport) =>
  scene(view).months.some(
    ({ box }) => box.x < viewport.width && box.y < viewport.height && box.x + box.width > 0 && box.y + box.height > 0,
  );

describe('zooming and dragging', () => {
  it('starts on the opening view', () => {
    expect(camera().view).toEqual(openingView(range, today, laptop));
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
    const [day] = scene(c.view).months[0].days;
    expect(day.rect.width).toBeGreaterThanOrEqual(viewport.width - 0.001);
    expect(day.rect.height).toBeGreaterThanOrEqual(viewport.height - 0.001);
    expect(c.view.scale).toBeCloseTo(Math.max(viewport.width / 32, 30));
  });

  it.each([laptop, phone])('zooms out no further than the whole range on $width x $height', (viewport) => {
    const c = camera(viewport);
    const middle = { x: viewport.width / 2, y: viewport.height / 2 };
    c.pinch(middle, middle, 1e-6);
    const boxes = scene(c.view).months.map((m) => m.box);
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
    expect(calendarInSight(c.view, laptop)).toBe(true);
  });

  it('cannot be lost by zooming into the blank margin', () => {
    const c = camera();
    c.pinch({ x: 0, y: 0 }, { x: 0, y: 0 }, 50);
    expect(calendarInSight(c.view, laptop)).toBe(true);
  });
});

const boxOf = (view: View, year: number, month: number) =>
  scene(view).months.find((m) => m.year === year && m.month === month)!;

/** The month is wholly on screen, centred, and fills one direction of it. */
function expectShowsMonth(view: View, viewport: Viewport, year: number, month: number) {
  const { area } = boxOf(view, year, month);
  expect(area.x).toBeGreaterThanOrEqual(0);
  expect(area.y).toBeGreaterThanOrEqual(0);
  expect(area.x + area.width).toBeLessThanOrEqual(viewport.width);
  expect(area.y + area.height).toBeLessThanOrEqual(viewport.height);
  expect(area.x + area.width / 2).toBeCloseTo(viewport.width / 2);
  expect(area.y + area.height / 2).toBeCloseTo(viewport.height / 2);
  expect(Math.max(area.width / viewport.width, area.height / viewport.height)).toBeGreaterThan(0.9);
}

/** Runs any animation to its end. */
const settle = (c: ReturnType<typeof camera>) => c.tick(1e9);

describe('moving to a month', () => {
  it('travels there smoothly', () => {
    const c = camera();
    const start = c.view;
    c.showMonth(2028, 11, 1000);
    expect(c.view).toEqual(start);
    expect(c.tick(1100)).toBe(true);
    const early = c.view;
    expect(early.scale).toBeGreaterThan(start.scale);
    expect(c.tick(1200)).toBe(true);
    expect(c.view.scale).toBeGreaterThan(early.scale);
    expect(c.tick(2000)).toBe(false);
    expect(c.view.scale).toBeGreaterThan(early.scale);
    expectShowsMonth(c.view, laptop, 2028, 11);
  });

  it('jumps there when the user prefers reduced motion', () => {
    const c = createCamera({ range, today, viewport: phone, reducedMotion: () => true });
    c.showMonth(2027, 7, 0);
    expect(c.moving).toBe(false);
    expectShowsMonth(c.view, phone, 2027, 7);
  });

  it('stops where it is when the user takes hold', () => {
    const c = camera();
    c.showMonth(2028, 11, 0);
    c.tick(100);
    const held = c.view;
    c.stop();
    expect(c.tick(1000)).toBe(false);
    expect(c.view).toEqual(held);
  });

  it.each([
    ['today, inside the range', { year: 2028, month: 5, day: 4 }, 2028, 5],
    ['the first month, before the range', { year: 2026, month: 12, day: 31 }, 2027, 1],
    ['the last month, after the range', { year: 2031, month: 2, day: 1 }, 2028, 12],
  ])('"Today" shows %s', (_name, date, year, month) => {
    const c = camera();
    c.showDate(date, 0);
    settle(c);
    expectShowsMonth(c.view, laptop, year, month);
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
  const rotated = { width: 700, height: 390 };

  it('still shows the whole year if the user has not moved', () => {
    const c = camera(phone);
    c.resize(rotated, today);
    expect(c.view).toEqual(openingView(range, today, rotated));
  });

  it('moves to the new year if it has begun and the user has not moved', () => {
    const c = camera();
    const newYear = { year: 2028, month: 1, day: 1 };
    c.resize(laptop, newYear);
    expect(c.view).toEqual(openingView(range, newYear, laptop));
  });

  it('keeps the place and size of what the user was looking at', () => {
    const c = camera(phone);
    c.pinch({ x: 100, y: 100 }, { x: 100, y: 100 }, 4);
    const middle = worldAt(c.view, { x: 195, y: 350 });
    const scale = c.view.scale;
    c.resize(rotated, today);
    expect(c.view.scale).toBeCloseTo(scale);
    expect(worldAt(c.view, { x: 350, y: 195 }).x).toBeCloseTo(middle.x);
    expect(worldAt(c.view, { x: 350, y: 195 }).y).toBeCloseTo(middle.y);
  });

  it('still arrives at the month when rotated on the way', () => {
    const c = camera(phone);
    c.showMonth(2027, 8, 0);
    c.tick(100);
    c.resize(rotated, today);
    settle(c);
    expectShowsMonth(c.view, rotated, 2027, 8);
  });

  it('ignores a window with no size', () => {
    const c = camera();
    c.drag(50, 50);
    const view = c.view;
    c.resize({ width: 0, height: 0 }, today);
    expect(c.view).toEqual(view);
  });
});
