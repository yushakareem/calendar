import { describe, expect, it } from 'vitest';
import { createCamera } from '../src/core/camera';
import { buildScene, hitTest } from '../src/core/scene';

const range = { firstYear: 2027, lastYear: 2028 };
const today = { year: 2027, month: 3, day: 10 };
const square = { width: 400, height: 400 };

describe('only what can be seen', () => {
  const camera = () => createCamera({ range, today, viewport: square, reducedMotion: () => true });
  const sceneOf = ({ year, arrangement, view, viewport }: ReturnType<typeof camera>) =>
    buildScene({ year, arrangement, today, view, viewport });

  it('keeps only the month zoomed into', () => {
    const c = camera();
    c.showYear(2028);
    c.showMonth(5, 0);
    const scene = sceneOf(c);
    expect(scene.months.map((m) => `${m.month}/${m.year}`)).toContain('5/2028');
    expect(scene.months.length).toBeLessThan(4);
    expect(hitTest(scene, { x: 200, y: 200 })).toMatchObject({ year: 2028, month: 5 });
  });

  it('keeps a month of which only the title shows', () => {
    const { year, arrangement } = camera();
    const all = buildScene({ year, arrangement, today, view: { x: 0, y: 0, scale: 1 } });
    const { box } = all.months[0];
    // A strip ending just above January's box, over its title.
    const strip = { x: 0, y: box.y - 10, scale: 1 };
    const scene = buildScene({ year, arrangement, today, view: strip, viewport: { width: 100, height: 5 } });
    expect(scene.months.map((m) => m.month)).toEqual([1]);
  });
});
