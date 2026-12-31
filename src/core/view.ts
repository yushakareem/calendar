/**
 * The camera over the surface. World point (x, y) is at the screen's top left
 * corner, and one world unit covers `scale` screen (CSS) pixels.
 */
export interface View {
  x: number;
  y: number;
  scale: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Rect extends Point {
  width: number;
  height: number;
}

export function toScreen(view: View, point: Point): Point {
  return { x: (point.x - view.x) * view.scale, y: (point.y - view.y) * view.scale };
}

export function rectToScreen(view: View, rect: Rect): Rect {
  return { ...toScreen(view, rect), width: rect.width * view.scale, height: rect.height * view.scale };
}

/** Pixels along each edge of the window. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface Viewport {
  width: number;
  height: number;
  /** Room kept for the controls and the device's safe areas. The surface is drawn under it too. */
  insets?: Insets;
}

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/** The part of the window that is not kept for anything else. */
export function freeArea({ width, height, insets = NO_INSETS }: Viewport): Rect {
  const { top, right, bottom, left } = insets;
  return { x: left, y: top, width: width - left - right, height: height - top - bottom };
}

/** The view that shows all of `rect`, centred in the free area, with `margin` pixels to spare around it. */
export function fitRect(rect: Rect, viewport: Viewport, margin: number): View {
  const free = freeArea(viewport);
  const scale = Math.max(
    Math.min((free.width - 2 * margin) / rect.width, (free.height - 2 * margin) / rect.height),
    0.01,
  );
  return {
    x: rect.x + rect.width / 2 - (free.x + free.width / 2) / scale,
    y: rect.y + rect.height / 2 - (free.y + free.height / 2) / scale,
    scale,
  };
}

/**
 * A step of the way from one view to another, `t` running from 0 to 1. The scale
 * changes by equal ratios, and a zoom homes in on one fixed point.
 */
export function viewBetween(from: View, to: View, t: number): View {
  if (t <= 0) return from;
  if (t >= 1) return to;
  const scale = from.scale * (to.scale / from.scale) ** t;
  const span = 1 / to.scale - 1 / from.scale;
  const along = Math.abs(span) * from.scale < 1e-9 ? t : (1 / scale - 1 / from.scale) / span;
  return { x: from.x + (to.x - from.x) * along, y: from.y + (to.y - from.y) * along, scale };
}

/** Whether any of `rect`, in screen pixels, is within the viewport. */
export function isOnScreen({ x, y, width, height }: Rect, viewport: Viewport): boolean {
  return x < viewport.width && y < viewport.height && x + width > 0 && y + height > 0;
}
