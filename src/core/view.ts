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

export interface Viewport {
  width: number;
  height: number;
}

/** The view that shows all of `rect`, centred, with `margin` pixels to spare around it. */
export function fitRect(rect: Rect, viewport: Viewport, margin: number): View {
  const scale = Math.max(
    Math.min((viewport.width - 2 * margin) / rect.width, (viewport.height - 2 * margin) / rect.height),
    0.01,
  );
  return {
    x: rect.x + rect.width / 2 - viewport.width / 2 / scale,
    y: rect.y + rect.height / 2 - viewport.height / 2 / scale,
    scale,
  };
}
