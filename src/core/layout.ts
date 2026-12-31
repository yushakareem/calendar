/** Where things sit on the surface, in world units. Knows nothing of the camera. */
import type { YearRange } from './config';
import type { Rect } from './view';

const MONTHS_PER_ROW = 3;
const MONTH_ROWS = 12 / MONTHS_PER_ROW;

const CELL_WIDTH = 32;
const CELL_HEIGHT = 28;
const BOX_PADDING = 4;
const WEEKDAY_HEIGHT = 24;
const TITLE_HEIGHT = 30;
const MONTH_GAP = 12;
const YEAR_GAP = 60;

const BOX_WIDTH = 7 * CELL_WIDTH + 2 * BOX_PADDING;
const BOX_HEIGHT = WEEKDAY_HEIGHT + 6 * CELL_HEIGHT + 2 * BOX_PADDING;
const SLOT_HEIGHT = TITLE_HEIGHT + BOX_HEIGHT;

const YEAR_WIDTH = MONTHS_PER_ROW * BOX_WIDTH + (MONTHS_PER_ROW - 1) * MONTH_GAP;
const YEAR_HEIGHT = MONTH_ROWS * SLOT_HEIGHT + (MONTH_ROWS - 1) * MONTH_GAP;

export const TEXT_SIZE = { title: 18, weekday: 12, day: 15 };

export function yearBounds(range: YearRange, year: number): Rect {
  return { x: 0, y: (year - range.firstYear) * (YEAR_HEIGHT + YEAR_GAP), width: YEAR_WIDTH, height: YEAR_HEIGHT };
}

export function monthBox(range: YearRange, year: number, month: number): Rect {
  const column = (month - 1) % MONTHS_PER_ROW;
  const row = Math.floor((month - 1) / MONTHS_PER_ROW);
  return {
    x: column * (BOX_WIDTH + MONTH_GAP),
    y: yearBounds(range, year).y + row * (SLOT_HEIGHT + MONTH_GAP) + TITLE_HEIGHT,
    width: BOX_WIDTH,
    height: BOX_HEIGHT,
  };
}

/** Centre of the title above a month box. */
export function titlePoint(box: Rect) {
  return { x: box.x + box.width / 2, y: box.y - TITLE_HEIGHT / 2 };
}

/** Centre of the heading over weekday column 0 (Monday) to 6 (Sunday). */
export function weekdayPoint(box: Rect, column: number) {
  return {
    x: box.x + BOX_PADDING + (column + 0.5) * CELL_WIDTH,
    y: box.y + BOX_PADDING + WEEKDAY_HEIGHT / 2,
  };
}

/** Cell 0 to 41 of a month's six weeks, counted row by row. */
export function dayCell(box: Rect, index: number): Rect {
  return {
    x: box.x + BOX_PADDING + (index % 7) * CELL_WIDTH,
    y: box.y + BOX_PADDING + WEEKDAY_HEIGHT + Math.floor(index / 7) * CELL_HEIGHT,
    width: CELL_WIDTH,
    height: CELL_HEIGHT,
  };
}

/** A month's box together with the title above it. */
export function withTitle(box: Rect): Rect {
  return { x: box.x, y: box.y - TITLE_HEIGHT, width: box.width, height: box.height + TITLE_HEIGHT };
}
