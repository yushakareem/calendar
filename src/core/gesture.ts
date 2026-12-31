/** Tells a tap from a drag or a pinch, and reads the wheel. No DOM. */
import type { Point } from './view';

export interface GestureHandlers {
  onDrag(dx: number, dy: number): void;
  /** Zoom by `factor` about `from`, carrying that point to `to`. */
  onPinch(from: Point, to: Point, factor: number): void;
  /** A click or tap that no second one followed. Never part of a drag or pinch. */
  onTap?(point: Point): void;
  onDoubleTap?(point: Point): void;
}

/** Runs `run` after `delay` milliseconds, unless the returned function is called. */
export type Later = (run: () => void, delay: number) => () => void;

const DOUBLE_TAP_TIME = 300;
/** How far a pointer may wander and still be still, in pixels. */
const slop = (kind: string) => (kind === 'mouse' ? 4 : 10);

interface Pointer {
  kind: string;
  at: Point;
}

export function createRecogniser(handlers: GestureHandlers, later: Later) {
  const pointers = new Map<number, Pointer>();
  /** Where the only pointer went down, while it may still be a tap. */
  let press: { from: Point; second: boolean } | undefined;
  let waiting: { point: Point; cancel: () => void } | undefined;

  function cancelTap(): void {
    waiting?.cancel();
    waiting = undefined;
  }

  function report(point: Point): void {
    waiting = undefined;
    handlers.onTap?.(point);
  }

  const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
  const middle = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

  return {
    get active(): number {
      return pointers.size;
    },
    cancelTap,
    down(id: number, point: Point, kind: string): void {
      if (pointers.size) {
        press = undefined;
        cancelTap();
      } else {
        const second = !!waiting && distance(waiting.point, point) <= 3 * slop(kind);
        // A tap somewhere else does not wait any longer.
        if (waiting && !second) {
          waiting.cancel();
          report(waiting.point);
        }
        cancelTap();
        press = { from: point, second };
      }
      pointers.set(id, { kind, at: point });
    },
    move(id: number, point: Point): void {
      const pointer = pointers.get(id);
      if (!pointer) return;
      let last = pointer.at;
      if (press) {
        if (distance(press.from, point) <= slop(pointer.kind)) return;
        last = press.from;
        press = undefined;
      }
      // Only the first two pointers steer.
      const [a, b] = [...pointers.values()];
      if (!b) {
        pointer.at = point;
        handlers.onDrag(point.x - last.x, point.y - last.y);
        return;
      }
      const from = middle(a.at, b.at);
      const spread = distance(a.at, b.at);
      pointer.at = point;
      if (pointer !== a && pointer !== b) return;
      handlers.onPinch(from, middle(a.at, b.at), spread > 0 ? distance(a.at, b.at) / spread || 1 : 1);
    },
    up(id: number): void {
      const pointer = pointers.get(id);
      if (!pointers.delete(id) || !press) return;
      const { second } = press;
      press = undefined;
      const point = pointer!.at;
      if (second) handlers.onDoubleTap?.(point);
      else waiting = { point, cancel: later(() => report(point), DOUBLE_TAP_TIME) };
    },
    cancel(id: number): void {
      if (pointers.delete(id)) press = undefined;
    },
    reset(): void {
      pointers.clear();
      press = undefined;
      cancelTap();
    },
  };
}

export interface WheelInput {
  deltaY: number;
  /** 0 pixels, 1 lines, 2 pages. */
  deltaMode: number;
  /** Set for a trackpad pinch in Chrome and Firefox. */
  ctrlKey: boolean;
}

const LINE_HEIGHT = 16;
const SCROLL_ZOOM = 0.002;
const PINCH_ZOOM = 0.01;
/** The most one Ctrl event counts, since a mouse wheel notch is far larger than a pinch step. */
const PINCH_LIMIT = 30;

/** How much one wheel event zooms; above 1 is closer. */
export function wheelFactor({ deltaY, deltaMode, ctrlKey }: WheelInput, pageHeight: number): number {
  const pixels = deltaY * (deltaMode === 1 ? LINE_HEIGHT : deltaMode === 2 ? pageHeight : 1);
  if (!ctrlKey) return Math.exp(-pixels * SCROLL_ZOOM);
  return Math.exp(-Math.max(-PINCH_LIMIT, Math.min(pixels, PINCH_LIMIT)) * PINCH_ZOOM);
}
