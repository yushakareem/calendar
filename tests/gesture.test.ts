import { describe, expect, it } from 'vitest';
import { createRecogniser, wheelFactor } from '../src/core/gesture';

/** A recogniser that logs what it recognises, with a clock the test turns. */
function recogniser() {
  const log: unknown[][] = [];
  let timers: (() => void)[] = [];
  const r = createRecogniser(
    {
      onDrag: (dx, dy) => log.push(['drag', dx, dy]),
      onPinch: (from, to, factor) => log.push(['pinch', from, to, factor]),
      onTap: (p) => log.push(['tap', p]),
    },
    (run) => {
      timers.push(run);
      return () => void (timers = timers.filter((t) => t !== run));
    },
  );
  const wait = () => timers.splice(0).forEach((run) => run());
  const tap = (x: number, y: number, kind = 'mouse', id = 1) => {
    r.down(id, { x, y }, kind);
    r.up(id);
  };
  return { r, log, wait, tap };
}

describe('click and tap', () => {
  it('reports a tap at once', () => {
    const { log, tap } = recogniser();
    tap(10, 20);
    expect(log).toEqual([['tap', { x: 10, y: 20 }]]);
  });

  it('reports a double tap as one tap, and a third quick one not at all', () => {
    const { log, tap } = recogniser();
    tap(10, 20);
    tap(12, 21);
    tap(11, 20);
    expect(log).toEqual([['tap', { x: 10, y: 20 }]]);
  });

  it('takes a tap in the same place again once a moment has passed', () => {
    const { log, wait, tap } = recogniser();
    tap(10, 20);
    wait();
    tap(10, 20);
    expect(log.map((e) => e[0])).toEqual(['tap', 'tap']);
  });

  it('allows a finger to land further off the second time than a mouse', () => {
    const touch = recogniser();
    touch.tap(10, 20, 'touch');
    touch.tap(30, 20, 'touch');
    expect(touch.log).toHaveLength(1);
    const mouse = recogniser();
    mouse.tap(10, 20);
    mouse.tap(30, 20);
    expect(mouse.log).toHaveLength(2);
  });

  it('ignores the wobble of a finger', () => {
    const { r, log, wait } = recogniser();
    r.down(1, { x: 10, y: 10 }, 'touch');
    r.move(1, { x: 15, y: 13 });
    r.up(1);
    wait();
    expect(log.map((e) => e[0])).toEqual(['tap']);
  });

  it('takes the next tap after the view has moved by other means', () => {
    const { r, log, tap } = recogniser();
    tap(10, 20);
    r.forgetTap();
    tap(10, 20);
    expect(log).toHaveLength(2);
  });
});

describe('drag', () => {
  it('drags by the whole movement, and is not a tap', () => {
    const { r, log, wait } = recogniser();
    r.down(1, { x: 10, y: 10 }, 'mouse');
    r.move(1, { x: 12, y: 10 });
    expect(log).toEqual([]);
    r.move(1, { x: 20, y: 15 });
    r.move(1, { x: 25, y: 15 });
    r.up(1);
    wait();
    expect(log).toEqual([['drag', 10, 5], ['drag', 5, 0]]);
  });

  it('ignores a pointer that was never put down', () => {
    const { r, log } = recogniser();
    r.move(9, { x: 100, y: 100 });
    r.up(9);
    expect(log).toEqual([]);
  });
});

describe('pinch', () => {
  const pinching = () => {
    const made = recogniser();
    made.r.down(1, { x: 100, y: 100 }, 'touch');
    made.r.down(2, { x: 200, y: 100 }, 'touch');
    return made;
  };

  it('zooms by the spread of the fingers and follows their middle', () => {
    const { r, log } = pinching();
    r.move(2, { x: 300, y: 100 });
    expect(log).toEqual([['pinch', { x: 150, y: 100 }, { x: 200, y: 100 }, 2]]);
  });

  it('goes on as a drag, without a jump, when one finger lifts', () => {
    const { r, log, wait } = pinching();
    r.move(2, { x: 300, y: 100 });
    r.up(1);
    r.move(2, { x: 310, y: 105 });
    r.up(2);
    wait();
    expect(log.slice(1)).toEqual([['drag', 10, 5]]);
  });

  it('is never a tap, even if the fingers did not move', () => {
    const { r, log, wait } = pinching();
    r.up(2);
    r.up(1);
    wait();
    expect(log).toEqual([]);
  });

  it('ignores a third finger until one of the first two lifts', () => {
    const { r, log } = pinching();
    r.down(3, { x: 500, y: 500 }, 'touch');
    r.move(3, { x: 600, y: 600 });
    expect(log).toEqual([]);
    r.up(1);
    r.move(3, { x: 600, y: 600 });
    expect(log).toEqual([['pinch', { x: 400, y: 350 }, { x: 400, y: 350 }, 1]]);
  });
});

describe('a gesture the system takes away', () => {
  it('leaves nothing behind after a cancel', () => {
    const { r, log, wait, tap } = recogniser();
    r.down(1, { x: 10, y: 10 }, 'touch');
    r.cancel(1);
    wait();
    expect(log).toEqual([]);
    expect(r.active).toBe(0);
    tap(10, 10, 'touch', 2);
    wait();
    expect(log.map((e) => e[0])).toEqual(['tap']);
  });

  it('goes on with the other finger when one is cancelled', () => {
    const { r, log, wait } = recogniser();
    r.down(1, { x: 100, y: 100 }, 'touch');
    r.down(2, { x: 200, y: 100 }, 'touch');
    r.cancel(2);
    r.move(1, { x: 110, y: 100 });
    r.up(1);
    wait();
    expect(log).toEqual([['drag', 10, 0]]);
  });

  it('forgets every pointer on reset', () => {
    const { r, log, wait } = recogniser();
    r.down(1, { x: 100, y: 100 }, 'touch');
    r.reset();
    r.move(1, { x: 200, y: 200 });
    wait();
    expect(r.active).toBe(0);
    expect(log).toEqual([]);
  });
});

describe('wheel and trackpad', () => {
  const wheel = (deltaY: number, deltaMode = 0, ctrlKey = false) => wheelFactor({ deltaY, deltaMode, ctrlKey }, 800);

  it('zooms in on scrolling up and out by as much on scrolling down', () => {
    expect(wheel(-100)).toBeGreaterThan(1.1);
    expect(wheel(-100) * wheel(100)).toBeCloseTo(1);
    expect(wheel(0)).toBe(1);
  });

  it('is continuous: many small turns add up to one large one', () => {
    expect(wheel(-5) ** 20).toBeCloseTo(wheel(-100));
  });

  it('reads lines and pages as well as pixels', () => {
    expect(wheel(-3, 1)).toBeCloseTo(wheel(-48));
    expect(wheel(-0.25, 2)).toBeCloseTo(wheel(-200));
  });

  it('is more sensitive to a trackpad pinch, but not wildly so to Ctrl and a wheel', () => {
    expect(wheel(-5, 0, true)).toBeGreaterThan(wheel(-5));
    expect(wheel(-120, 0, true)).toBeLessThan(1.5);
  });
});
