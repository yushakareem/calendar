/**
 * Where things sit on the surface, in world units. One year is on it at a time,
 * arranged to suit the shape of the window. Knows nothing of the camera.
 */
import { type Rect, type Viewport, freeArea } from './view';

/** How one year is laid out. It follows from the window: see `arrangementFor`. */
export interface Arrangement {
  monthsPerRow: 3 | 6;
  cellHeight: number;
}

export const CELL_WIDTH = 32;
export const CELL_HEIGHT = 28;
/** A day taller than this against its width no longer makes a month look like one. */
const TALLEST_CELL = 1.5 * CELL_WIDTH;
/** The window must be this far past square before the arrangement turns. */
const PAST_SQUARE = 1.05;

const BOX_PADDING = 4;
const WEEKDAY_HEIGHT = 24;
const TITLE_HEIGHT = 30;
const MONTH_GAP = 12;
const BOX_WIDTH = 7 * CELL_WIDTH + 2 * BOX_PADDING;

/** Pixels to spare around the year when the whole of it is shown. */
export const YEAR_MARGIN = 8;

export const TEXT_SIZE = { title: 18, weekday: 12 };

const boxHeight = ({ cellHeight }: Arrangement) => WEEKDAY_HEIGHT + 6 * cellHeight + 2 * BOX_PADDING;
const slotHeight = (arrangement: Arrangement) => TITLE_HEIGHT + boxHeight(arrangement);

export function yearBounds(arrangement: Arrangement): Rect {
  const { monthsPerRow } = arrangement;
  const rows = 12 / monthsPerRow;
  return {
    x: 0,
    y: 0,
    width: monthsPerRow * BOX_WIDTH + (monthsPerRow - 1) * MONTH_GAP,
    height: rows * slotHeight(arrangement) + (rows - 1) * MONTH_GAP,
  };
}

/**
 * Six months in a row for a window wider than tall, three for one taller than
 * wide. A wide window's days are made taller to use its height. `previous` keeps
 * the arrangement from turning back and forth around the square.
 */
export function arrangementFor(window: Viewport, previous?: Arrangement): Arrangement {
  const ratio = window.width / window.height;
  let wide = ratio > 1;
  if (previous) wide = previous.monthsPerRow === 6 ? ratio > 1 / PAST_SQUARE : ratio > PAST_SQUARE;
  if (!wide) return { monthsPerRow: 3, cellHeight: CELL_HEIGHT };

  const free = freeArea(window);
  const flat: Arrangement = { monthsPerRow: 6, cellHeight: CELL_HEIGHT };
  const { width, height } = yearBounds(flat);
  // The year's height, in world units, that fills the window at the scale its width allows.
  const scale = (free.width - 2 * YEAR_MARGIN) / width;
  const room = (free.height - 2 * YEAR_MARGIN) / scale;
  // Two rows of six weeks share what is left over.
  const taller = CELL_HEIGHT + (room - height) / 12;
  const cellHeight = scale > 0 ? Math.min(Math.max(taller, CELL_HEIGHT), TALLEST_CELL) : CELL_HEIGHT;
  return { monthsPerRow: 6, cellHeight };
}

export function monthBox(arrangement: Arrangement, month: number): Rect {
  const { monthsPerRow } = arrangement;
  const column = (month - 1) % monthsPerRow;
  const row = Math.floor((month - 1) / monthsPerRow);
  return {
    x: column * (BOX_WIDTH + MONTH_GAP),
    y: row * (slotHeight(arrangement) + MONTH_GAP) + TITLE_HEIGHT,
    width: BOX_WIDTH,
    height: boxHeight(arrangement),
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
export function dayCell({ cellHeight }: Arrangement, box: Rect, index: number): Rect {
  return {
    x: box.x + BOX_PADDING + (index % 7) * CELL_WIDTH,
    y: box.y + BOX_PADDING + WEEKDAY_HEIGHT + Math.floor(index / 7) * cellHeight,
    width: CELL_WIDTH,
    height: cellHeight,
  };
}

/** A month's box together with the title above it. */
export function withTitle(box: Rect): Rect {
  return { x: box.x, y: box.y - TITLE_HEIGHT, width: box.width, height: box.height + TITLE_HEIGHT };
}
