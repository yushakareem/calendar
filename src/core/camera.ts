/** How the view moves over the surface: zoom, drag and their limits. No DOM. */
import type { YearRange } from './config';
import type { CalendarDate } from './dates';
import { dayCell, monthBox, withTitle, yearBounds } from './layout';
import { openingView } from './scene';
import { type Point, type Rect, type View, type Viewport, fitRect, viewBetween } from './view';

const RANGE_MARGIN = 8;
const MONTH_MARGIN = 8;
/** At least this many pixels per world unit at the deepest zoom, so that hours have room. */
const HOURS_SCALE = 30;
/** How long a move to a month takes, in milliseconds. */
const FLIGHT_TIME = 450;
/** The time in which the wheel zoom covers about two thirds of what is left. */
const GLIDE_TIME = 60;

interface Limits {
  /** The centre of the screen never leaves this world area. */
  bounds: Rect;
  minScale: number;
  maxScale: number;
}

function limitsFor(range: YearRange, viewport: Viewport): Limits {
  const top = yearBounds(range, range.firstYear);
  const bottom = yearBounds(range, range.lastYear);
  const whole = { ...top, height: bottom.y + bottom.height - top.y };
  // From the first month box to the last, so that a corner of the limits still shows one.
  const first = monthBox(range, range.firstYear, 1);
  const bounds = { ...whole, y: first.y, height: whole.y + whole.height - first.y };
  const day = dayCell(first, 0);
  const minScale = fitRect(whole, viewport, RANGE_MARGIN).scale;
  // Deep enough for one day to cover the whole screen and to show its hours.
  const maxScale = Math.max(viewport.width / day.width, viewport.height / day.height, HOURS_SCALE, minScale);
  return { bounds, minScale, maxScale };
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

function nearestDate({ firstYear, lastYear }: YearRange, date: CalendarDate): CalendarDate {
  if (date.year < firstYear) return { year: firstYear, month: 1, day: 1 };
  if (date.year > lastYear) return { year: lastYear, month: 12, day: 31 };
  return date;
}

/**
 * Holds the view and changes it in answer to the user. Until the first change it
 * is the opening view. Times (`now`) are milliseconds from any fixed start;
 * while `moving`, call `tick` once a frame.
 */
export function createCamera({ range, today, viewport, reducedMotion = () => false }: CameraOptions) {
  let view = openingView(range, today, viewport);
  let touched = false;
  let flight: Flight | undefined;
  let glide: Glide | undefined;
  const limits = () => limitsFor(range, viewport);

  /** Zooms about `from`, then carries that point to `to`; limits apply to each step. */
  function transform(from: Point, to: Point, factor: number): void {
    const { minScale, maxScale } = limits();
    const allowed = clamp(view.scale * factor, minScale, maxScale) / view.scale;
    view = clampView(panBy(zoomAt(view, from, allowed), to.x - from.x, to.y - from.y), viewport, limits());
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

  function showMonth(year: number, month: number, now: number): void {
    flyTo(
      () => clampView(fitRect(withTitle(monthBox(range, year, month)), viewport, MONTH_MARGIN), viewport, limits()),
      now,
    );
  }

  return {
    get view(): View {
      return view;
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
    showMonth,
    /** The "Today" button: the month of `date`, or the nearest one in the range. */
    showDate(date: CalendarDate, now: number): void {
      const { year, month } = nearestDate(range, date);
      showMonth(year, month, now);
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
      const last = viewport;
      viewport = next;
      if (!touched) {
        view = openingView(range, now, viewport);
        return;
      }
      if (next.width === last.width && next.height === last.height) return;
      // The same point stays in the middle of the screen, at the same size.
      const keep = (old: View) =>
        clampView(panBy(old, (next.width - last.width) / 2, (next.height - last.height) / 2), viewport, limits());
      view = keep(view);
      if (flight) flight.from = keep(flight.from);
    },
  };
}
