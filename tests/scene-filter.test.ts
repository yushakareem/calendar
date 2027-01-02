import { describe, expect, it } from 'vitest';
import { createCamera } from '../src/core/camera';
import { createCategoryFilter } from '../src/core/category-filter';
import { buildScene, hitTest } from '../src/core/scene';
import { TALL, type Row, dayOf, on, rows, today } from './scene-helpers';

// Pixels per world unit: a cell holds several rows.
const MONTH = 3;
const categories = [{ name: 'Work', color: 'blue' }];

const visit = (i: number): Row => ['2027-01-12', `Test: visit ${i}`, { category: 'Work' }];
const list = rows(...Array.from({ length: 12 }, (_, i) => visit(i)), ['2027-01-12', 'Test: zoo']);

function january(hide: boolean) {
  const filter = createCategoryFilter();
  filter.setHidden('Work', hide);
  const view = { x: 0, y: 0, scale: MONTH };
  const scene = buildScene({ year: 2027, arrangement: TALL, today, view, events: filter.events(list, categories) });
  return { scene, month: scene.months[0] };
}

describe('hidden events', () => {
  it('take no row and are not counted in "+N more"', () => {
    expect(dayOf(january(false).month, 12).hidden).toBeGreaterThan(0);
    const { month } = january(true);
    expect(month.more).toEqual([]);
    expect(dayOf(month, 12).hidden).toBe(0);
    // The one left takes the first row.
    const [left] = on(month, 12);
    expect(on(month, 12).map((p) => p.eventId)).toEqual(['e13']);
    expect(left.rect.y).toBe(on(january(false).month, 12)[0].rect.y);
  });

  it('cannot be tapped', () => {
    const second = on(january(false).month, 12)[1].rect;
    const point = { x: second.x + second.width / 2, y: second.y + second.height / 2 };
    expect(hitTest(january(false).scene, point)?.eventId).toBeDefined();
    expect(hitTest(january(true).scene, point)?.eventId).toBeUndefined();
  });
});

describe('a day with hidden events', () => {
  const early = rows(
    ['2027-03-17', 'Test: early', { start_time: '05:00', duration: '1h', category: 'Work' }],
    ['2027-03-17', 'Test: late', { start_time: '15:00', duration: '1h' }],
  );
  const viewport = { width: 844, height: 340, insets: { top: 56, right: 0, bottom: 60, left: 0 } };

  /** Where the hours start when going to the day. */
  function opensAt(hide: boolean): number {
    const filter = createCategoryFilter();
    filter.setHidden('Work', hide);
    const events = filter.events(early, categories);
    const camera = createCamera({ range: { firstYear: 2027, lastYear: 2028 }, today, viewport, reducedMotion: () => true });
    camera.showDay({ year: 2027, month: 3, day: 17 }, 0, events);
    const { year, arrangement, view } = camera;
    const scene = buildScene({ year, arrangement, today, view, viewport, events });
    const { timeline } = scene.months.find((m) => m.month === 3)!.days.find((d) => d.inMonth && d.date.day === 17)!;
    return (timeline!.shownFrom - timeline!.top) / timeline!.hourHeight;
  }

  it('opens at the first event that is shown', () => {
    expect(opensAt(true)).toBeGreaterThan(opensAt(false) + 5);
  });
});
