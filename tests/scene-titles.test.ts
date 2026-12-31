import { expect, it } from 'vitest';
import { on, rows, show } from './scene-helpers';

const holiday = rows(['2027-03-08', 'Test: long holiday', { end_date: '2027-03-14' }]);
const phone = { width: 390, height: 700 };

// 8 March 2027 is a Monday, so the bar fills one week.
const titleWhenLeftEdgeIs = (day: number, scale: number, offset = 0) => {
  const whole = on(show(holiday, scale).month(2027, 3), day)[0].rect;
  const cell = show(holiday, scale).month(2027, 3).days.find((d) => d.inMonth && d.date.day === day)!.rect;
  const view = { x: (cell.x + offset) / scale, y: (whole.y - 100) / scale, scale };
  return on(show(holiday, view, phone).month(2027, 3), day)[0];
};

it.each([5, 8, 12])('keeps the title of a bar that starts off screen in sight, at scale %d', (scale) => {
  const { title, rect } = titleWhenLeftEdgeIs(11, scale);
  expect(rect.x).toBeLessThan(0);
  expect(title!.x).toBeCloseTo(4);
});

it('keeps the title inside a bar whose end is about to leave the screen', () => {
  const cellWidth = 32 * 8;
  const { title, rect } = titleWhenLeftEdgeIs(14, 8, cellWidth - 20);
  expect(title!.x).toBeLessThan(rect.x + rect.width - 30);
});
