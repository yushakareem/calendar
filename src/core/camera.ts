/** How the view moves over the surface: zoom, drag and their limits. No DOM. */
import type { YearRange } from './config';
import type { CalendarDate } from './dates';
import { type Arrangement, arrangementFor, dayCell, monthBox, withTitle, yearBounds } from './layout';
import { openingView } from './scene';
import { TIMELINE_TO } from './timeline';
import { NO_INSETS, type Point, type Rect, type View, type Viewport, fitRect, freeArea, viewBetween } from './view';
import { nearestYear } from './years';

const MONTH_MARGIN = 8;
/** Cells are at least this high on screen at the deepest zoom, so that hours have room. */
const HOURS_HEIGHT = 840;
/** A view within this much of the whole year's scale has not been zoomed. */
const NOT_ZOOMED = 1.01;
/** Zoomed past this many times a month's scale, the user is looking at days. */
const DAY_ZOOM = 2;
/** How long a move to a month takes, in milliseconds. */
const FLIGHT_TIME = 450;
/** The time in which the wheel zoom covers about two thirds of what is left. */
const GLIDE_TIME = 60;

/** A window and the arrangement that suits it. */
interface Shape {
  viewport: Viewport;
  arrangement: Arrangement;
}

interface Limits {
  /** The centre of the screen never leaves this world area. */
  bounds: Rect;
  minScale: number;
  maxScale: number;
}

function limitsFor({ viewport, arrangement }: Shape): Limits {
  const year = yearBounds(arrangement);
  // From the first month box to the last, so that a corner of the limits still shows one.
  const first = monthBox(arrangement, 1);
  const bounds = { ...year, y: first.y, height: year.y + year.height - first.y };
  const day = dayCell(arrangement, first, 0);
  const minScale = openingView(arrangement, viewport).scale;
  // Deep enough for one day to cover the whole screen and to show its hours.
  const maxScale = Math.max(
    viewport.width / day.width,
    viewport.height / day.height,
    HOURS_HEIGHT / day.height,
    minScale,
  );
  return { bounds, minScale, maxScale };
}

/**
 * Where a month is shown: the free area, but down to the bottom edge. A month is
 * narrow enough to sit between the buttons in the bottom corners.
 */
function monthArea(viewport: Viewport): Viewport {
  return { ...viewport, insets: { ...(viewport.insets ?? NO_INSETS), bottom: 0 } };
}

function monthView({ viewport, arrangement }: Shape, month: number): View {
  return fitRect(withTitle(monthBox(arrangement, month)), monthArea(viewport), MONTH_MARGIN);
}

/** The month whose box and title are nearest to a world point. */
function monthAt(arrangement: Arrangement, { x, y }: Point): number {
  const away = (month: number) => {
    const area = withTitle(monthBox(arrangement, month));
    return Math.hypot(Math.max(area.x - x, x - area.x - area.width, 0), Math.max(area.y - y, y - area.y - area.height, 0));
  };
  return Array.from({ length: 12 }, (_, i) => i + 1).reduce((best, month) => (away(month) < away(best) ? month : best));
}

/**
 * The same place in a month of another arrangement, to the day and the part of
 * the day. Headings and gaps keep their size; only the weeks change height.
 */
function samePlace(point: Point, month: number, from: Arrangement, to: Arrangement): Point {
  const before = monthBox(from, month);
  const after = monthBox(to, month);
  const grid = dayCell(from, before, 0).y;
  const weeks = 6 * from.cellHeight;
  const down = point.y - grid;
  const moved =
    down <= 0 ? down
    : down >= weeks ? down + 6 * (to.cellHeight - from.cellHeight)
    : (down / from.cellHeight) * to.cellHeight;
  return { x: after.x + point.x - before.x, y: dayCell(to, after, 0).y + moved };
}

/**
 * The view of another window that shows what was in the middle of this one.
 * Positions differ between arrangements, so it goes by month and day.
 */
function carried(view: View, from: Shape, to: Shape): View {
  if (view.scale <= limitsFor(from).minScale * NOT_ZOOMED) return openingView(to.arrangement, to.viewport);
  const centre = (viewport: Viewport) => {
    const free = freeArea(monthArea(viewport));
    return { x: free.x + free.width / 2, y: free.y + free.height / 2 };
  };
  const old = centre(from.viewport);
  const point = { x: view.x + old.x / view.scale, y: view.y + old.y / view.scale };
  const month = monthAt(from.arrangement, point);
  const fitted = monthView(from, month).scale;
  const turned = from.arrangement.monthsPerRow !== to.arrangement.monthsPerRow;
  const onDays = view.scale > DAY_ZOOM * fitted;

  let scale = view.scale;
  let place = samePlace(point, month, from.arrangement, to.arrangement);
  if (turned && onDays) {
    // The day keeps its share of the screen's width, without losing its hours.
    const height = Math.min(view.scale * from.arrangement.cellHeight, TIMELINE_TO);
    scale = Math.max((view.scale * to.viewport.width) / from.viewport.width, height / to.arrangement.cellHeight);
  } else if (turned) {
    // As large as before against a month that fills the screen.
    scale = (view.scale * monthView(to, month).scale) / fitted;
    const a = withTitle(monthBox(from.arrangement, month));
    const b = withTitle(monthBox(to.arrangement, month));
    place = { x: b.x + (point.x - a.x) * (b.width / a.width), y: b.y + (point.y - a.y) * (b.height / a.height) };
  }
  const limits = limitsFor(to);
  scale = clamp(scale, limits.minScale, limits.maxScale);
  const now = centre(to.viewport);
  return clampView({ x: place.x - now.x / scale, y: place.y - now.y / scale, scale }, to.viewport, limits);
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** `view` with `point` (screen pixels) staying over the same place, `factor` times as large. */
function zoomAt(view: View, point: Point, factor: number): View {
  const scale = view.scale * factor;
  return {
    x: view.x + point.x / view.scale - point.x / scale,
    y: view.y + point.y / view.scale - point.y / scale,
    scale,
  };
}

/** `view` with the surface moved by (dx, dy) screen pixels. */
function panBy(view: View, dx: number, dy: number): View {
  return { x: view.x - dx / view.scale, y: view.y - dy / view.scale, scale: view.scale };
}

function clampView(view: View, viewport: Viewport, { bounds, minScale, maxScale }: Limits): View {
  const scale = clamp(view.scale, minScale, maxScale);
  // A change of scale alone keeps the middle of the screen where it was.
  const x = clamp(view.x + viewport.width / 2 / view.scale, bounds.x, bounds.x + bounds.width);
  const y = clamp(view.y + viewport.height / 2 / view.scale, bounds.y, bounds.y + bounds.height);
  return { x: x - viewport.width / 2 / scale, y: y - viewport.height / 2 / scale, scale };
}

export interface CameraOptions {
  range: YearRange;
  today: CalendarDate;
  viewport: Viewport;
  reducedMotion?: () => boolean;
}

/** A move towards `target`, worked out afresh so that it follows a resize. */
interface Flight {
  from: View;
  target: () => View;
  start: number;
}

/** Wheel zoom not yet applied, as a natural logarithm of the factor. */
interface Glide {
  anchor: Point;
  remaining: number;
  last: number;
}

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

function nearestDate(range: YearRange, date: CalendarDate): CalendarDate {
  const year = nearestYear(range, date.year);
  if (year === date.year) return date;
  return year > date.year ? { year, month: 1, day: 1 } : { year, month: 12, day: 31 };
}

const sameShape = (a: Viewport, b: Viewport) =>
  a.width === b.width &&
  a.height === b.height &&
  (['top', 'right', 'bottom', 'left'] as const).every((side) => a.insets?.[side] === b.insets?.[side]);

/**
 * Holds the year, its arrangement and the view, and changes them in answer to the
 * user. Until the first change it is the opening view. Times (`now`) are
 * milliseconds from any fixed start; while `moving`, call `tick` once a frame.
 */
export function createCamera({ range, today, viewport, reducedMotion = () => false }: CameraOptions) {
  let year = nearestYear(range, today.year);
  let shape: Shape = { viewport, arrangement: arrangementFor(viewport) };
  let view = openingView(shape.arrangement, viewport);
  let touched = false;
  let flight: Flight | undefined;
  let glide: Glide | undefined;

  /** Zooms about `from`, then carries that point to `to`; limits apply to each step. */
  function transform(from: Point, to: Point, factor: number): void {
    const limits = limitsFor(shape);
    const allowed = clamp(view.scale * factor, limits.minScale, limits.maxScale) / view.scale;
    view = clampView(panBy(zoomAt(view, from, allowed), to.x - from.x, to.y - from.y), shape.viewport, limits);
    touched = true;
  }

  function stop(): void {
    flight = undefined;
    glide = undefined;
  }

  function flyTo(target: () => View, now: number): void {
    stop();
    touched = true;
    if (reducedMotion()) view = target();
    else flight = { from: view, target, start: now };
  }

  function showMonth(month: number, now: number): void {
    flyTo(() => clampView(monthView(shape, month), shape.viewport, limitsFor(shape)), now);
  }

  return {
    get view(): View {
      return view;
    },
    get year(): number {
      return year;
    },
    get arrangement(): Arrangement {
      return shape.arrangement;
    },
    /** The window the arrangement and view are for. */
    get viewport(): Viewport {
      return shape.viewport;
    },
    get moving(): boolean {
      return !!(flight || glide);
    },
    stop,
    drag(dx: number, dy: number): void {
      stop();
      transform({ x: 0, y: 0 }, { x: dx, y: dy }, 1);
    },
    /** Zooms by `factor` about the screen point `from`, moving that point to `to`. */
    pinch(from: Point, to: Point, factor: number): void {
      stop();
      transform(from, to, factor);
    },
    wheelZoom(anchor: Point, factor: number, now: number): void {
      if (factor === 1) return;
      flight = undefined;
      if (reducedMotion()) return transform(anchor, anchor, factor);
      const step = Math.log(factor);
      const onward = glide && glide.remaining * step > 0;
      glide = { anchor, remaining: onward ? glide!.remaining + step : step, last: onward ? glide!.last : now };
    },
    /** Shows another year, the whole of it; past an end of the range, the year at that end. */
    showYear(next: number): void {
      const to = nearestYear(range, next);
      if (to === year) return;
      stop();
      year = to;
      touched = true;
      view = openingView(shape.arrangement, shape.viewport);
    },
    /** Goes to a month of the year shown. */
    showMonth,
    /** Whether going to the month would bring its days closer. */
    comesCloser(month: number): boolean {
      return view.scale < monthView(shape, month).scale * 0.99;
    },
    /** The "Today" button: the month of `date`, or the nearest one in the range. */
    showDate(date: CalendarDate, now: number): void {
      const nearest = nearestDate(range, date);
      year = nearest.year;
      showMonth(nearest.month, now);
    },
    /** Advances any animation; true while there is more to come. */
    tick(now: number): boolean {
      if (flight) {
        const t = clamp((now - flight.start) / FLIGHT_TIME, 0, 1);
        view = viewBetween(flight.from, flight.target(), ease(t));
        if (t === 1) flight = undefined;
      }
      if (glide) {
        const share = 1 - Math.exp(-Math.max(now - glide.last, 0) / GLIDE_TIME);
        const done = Math.abs(glide.remaining) * (1 - share) < 0.001;
        const step = done ? glide.remaining : glide.remaining * share;
        const before = view.scale;
        transform(glide.anchor, glide.anchor, Math.exp(step));
        const stuck = step !== 0 && view.scale === before;
        glide = done || stuck ? undefined : { ...glide, remaining: glide.remaining - step, last: now };
      }
      return !!(flight || glide);
    },
    resize(next: Viewport, now: CalendarDate): void {
      if (!next.width || !next.height) return;
      const last = shape;
      const to: Shape = { viewport: next, arrangement: arrangementFor(next, last.arrangement) };
      shape = to;
      if (!touched) {
        year = nearestYear(range, now.year);
        view = openingView(to.arrangement, next);
        return;
      }
      if (sameShape(last.viewport, next)) return;
      view = carried(view, last, to);
      if (flight) flight.from = carried(flight.from, last, to);
    },
  };
}
