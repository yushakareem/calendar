/**
 * The hourly day view, in screen pixels: how far along the change from rows to
 * hours is, where the day's column and hours sit, and how overlapping events
 * share the width. No DOM.
 */
import type { Point, Rect, Viewport } from './view';

/** A day cell's height on screen where the change to hours starts, and where it is complete. */
export const TIMELINE_FROM = 476;
export const TIMELINE_TO = 756;

/** An event without a duration, or a shorter one, takes up this many minutes. */
export const SHORTEST_BLOCK = 30;

const DAY = 24 * 60;
/** Room for "00:00" at the left of the hours. */
const GUTTER = 48;
/** Clear space under the last hour. */
const FOOT = 8;

export const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
/** 0 up to `from`, 1 from `to`, and a straight line between. */
export const ramp = (value: number, from: number, to: number) => clamp((value - from) / (to - from), 0, 1);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const lerpRect = (a: Rect, b: Rect, t: number): Rect => ({
  x: lerp(a.x, b.x, t),
  y: lerp(a.y, b.y, t),
  width: lerp(a.width, b.width, t),
  height: lerp(a.height, b.height, t),
});

/** 0 while days show rows, 1 once they show hours. Continuous and eased between. */
export function timelineShare(cellHeight: number): number {
  const t = ramp(cellHeight, TIMELINE_FROM, TIMELINE_TO);
  return t * t * (3 - 2 * t);
}

/**
 * The part of a day cell that the timeline uses. A cell wider than the screen
 * (a narrow phone) keeps its hours and events across the screen while the user
 * drags within the day.
 */
export function dayColumn(cell: Rect, viewport?: Viewport): { left: number; width: number } {
  if (!viewport) return { left: cell.x, width: cell.width };
  const width = Math.min(cell.width, viewport.width);
  return { left: clamp(0, cell.x, cell.x + cell.width - width), width };
}

export interface HourLine {
  y: number;
  text: string;
  /** Odd hours fade out where the hours are close together. */
  opacity: number;
}

export interface Timeline {
  /** How far the change from rows to hours has gone, 0 to 1. */
  opacity: number;
  /** The day's column. Hour labels are in the `gutter` at its left. */
  left: number;
  width: number;
  gutter: number;
  /** Where the gutter is drawn: kept on screen while any of the day is beside it. */
  labelLeft: number;
  /** Where 00:00 is. */
  top: number;
  /** Above this is the all-day area; hours dragged there are under it. */
  shownFrom: number;
  /** Whether the all-day events stay under the date while the hours are dragged. */
  pinned: boolean;
  hourHeight: number;
  /** The hour lines that are on screen. */
  hours: HourLine[];
}

/**
 * The hours of a day cell, starting at `top` (below the date and the all-day
 * events). `lift` is how far down those have been brought to stay in sight.
 */
export function timelineOf(
  cell: Rect,
  top: number,
  opacity: number,
  viewport?: Viewport,
  { pinned = false, lift = 0 } = {},
): Timeline {
  const { left, width } = dayColumn(cell, viewport);
  const hourHeight = Math.max(cell.y + cell.height - FOOT - top, 0) / 24;
  const hours: HourLine[] = [];
  for (let hour = 0; hour < 24; hour++) {
    const y = top + hour * hourHeight;
    if (viewport && (y < -hourHeight || y > viewport.height)) continue;
    const text = `${String(hour).padStart(2, '0')}:00`;
    hours.push({ y, text, opacity: hour % 2 ? ramp(hourHeight, 12, 18) : 1 });
  }
  const gutter = Math.min(GUTTER, width * 0.2);
  const labelLeft = viewport ? clamp(0, left, left + width - gutter) : left;
  return { opacity, left, width, gutter, labelLeft, top, shownFrom: top + lift, pinned, hourHeight, hours };
}

/** Minutes after midnight under a point of the screen, to the quarter hour below. */
export function timeAt({ top, hourHeight }: Timeline, { y }: Point): number | undefined {
  if (y < top || hourHeight <= 0) return undefined;
  return clamp(Math.floor(((y - top) / hourHeight) * 4) * 15, 0, DAY - 15);
}

export interface Minutes {
  from: number;
  to: number;
}

/** A block's place among those it overlaps: column `column` of `columns`. */
export interface Slot extends Minutes {
  column: number;
  columns: number;
}

/**
 * Side-by-side placement, in the order given (by start time). Every block is at
 * least `SHORTEST_BLOCK` long and ends by midnight, so blocks that are drawn
 * can never cover each other. Independent of the zoom, so nothing swaps places.
 */
export function placeSideBySide(times: readonly Minutes[]): Slot[] {
  const slots: Slot[] = times.map((time) => {
    const from = Math.min(time.from, DAY - SHORTEST_BLOCK);
    const to = clamp(time.to, from + SHORTEST_BLOCK, DAY);
    return { from, to, column: 0, columns: 1 };
  });
  let group: Slot[] = [];
  /** When each column of the group becomes free. */
  let ends: number[] = [];
  const close = () => group.forEach((slot) => (slot.columns = ends.length));
  for (const slot of [...slots].sort((a, b) => a.from - b.from)) {
    if (ends.every((end) => end <= slot.from)) {
      close();
      group = [];
      ends = [];
    }
    const free = ends.findIndex((end) => end <= slot.from);
    slot.column = free < 0 ? ends.length : free;
    ends[slot.column] = slot.to;
    group.push(slot);
  }
  close();
  return slots;
}

/** The pixels of a slot, with a pixel's gap below and to the right. */
export function slotRect({ left, width, gutter, top, hourHeight }: Timeline, slot: Slot, inset: number): Rect {
  const each = (width - gutter - inset) / slot.columns;
  return {
    x: left + gutter + slot.column * each,
    y: top + (slot.from / 60) * hourHeight,
    width: Math.max(each - 1, 1),
    height: Math.max(((slot.to - slot.from) / 60) * hourHeight - 1, 1),
  };
}
