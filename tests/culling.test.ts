import { describe, expect, it } from 'vitest';
import { createCamera } from '../src/core/camera';
import { buildScene, hitTest } from '../src/core/scene';

const range = { firstYear: 2027, lastYear: 2028 };
const today = { year: 2027, month: 3, day: 10 };
const viewport = { width: 1440, height: 800 };

describe('only what can be seen', () => {
  const camera = () => createCamera({ range, today, viewport, reducedMotion: () => true });
  const shown = (view: ReturnType<typeof camera>['view']) =>
    buildScene({ range, today, view, viewport }).months.map((m) => `${m.month}/${m.year}`);

  it('leaves out the year that is off screen on opening', () => {
    expect(shown(camera().view)).toHaveLength(12);
  });

  it('keeps only the month zoomed into', () => {
    const c = createCamera({ range, today, viewport: { width: 400, height: 400 }, reducedMotion: () => true });
    c.showMonth(2028, 5, 0);
    const scene = buildScene({ range, today, view: c.view, viewport: { width: 400, height: 400 } });
    expect(scene.months.map((m) => `${m.month}/${m.year}`)).toContain('5/2028');
    expect(scene.months.length).toBeLessThan(4);
    expect(hitTest(scene, { x: 200, y: 200 })).toMatchObject({ year: 2028, month: 5 });
  });

  it('keeps a month of which only the title shows', () => {
    const all = buildScene({ range, today, view: { x: 0, y: 0, scale: 1 } });
    const { box } = all.months[0];
    // A strip ending just above January's box, over its title.
    const strip = { x: 0, y: box.y - 10, scale: 1 };
    const scene = buildScene({ range, today, view: strip, viewport: { width: 100, height: 5 } });
    expect(scene.months.map((m) => m.month)).toEqual([1]);
  });
});
