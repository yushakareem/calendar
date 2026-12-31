import { type EventRow, readRows } from '../src/core/events';
import { type MonthShape, buildScene } from '../src/core/scene';
import type { Rect, View, Viewport } from '../src/core/view';

export const range = { firstYear: 2027, lastYear: 2028 };
export const today = { year: 2027, month: 3, day: 10 };

export type Row = [start: string, title: string, more?: EventRow];

export const rows = (...list: Row[]): EventRow[] =>
  list.map(([start_date, title, more], i) => ({ ...more, id: `e${i + 1}`, start_date, title }));

export function show(list: EventRow[], view: number | View, viewport?: Viewport) {
  const at = typeof view === 'number' ? { x: 0, y: 0, scale: view } : view;
  const scene = buildScene({ range, today, view: at, viewport, events: readRows(list).events });
  const month = (year: number, m: number) => scene.months.find((s) => s.year === year && s.month === m)!;
  return { scene, month };
}

export const dayOf = (month: MonthShape, day: number) => month.days.find((d) => d.inMonth && d.date.day === day)!;

export const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width - 0.01 && b.x < a.x + a.width - 0.01 && a.y < b.y + b.height - 0.01 && b.y < a.y + a.height - 0.01;

/** The event pieces over one of the month's own days, top to bottom. */
export function on(month: MonthShape, day: number) {
  const cell = dayOf(month, day).rect;
  return month.events.filter((p) => overlaps(p.rect, cell)).sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x);
}
