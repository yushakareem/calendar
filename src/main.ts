import { listenForGestures } from './browser/gestures';
import { createSurface } from './browser/surface';
import { createCamera } from './core/camera';
import { YEAR_RANGE } from './core/config';
import type { CalendarDate } from './core/dates';
import { type Scene, buildScene, hitTest } from './core/scene';

/** The date on this device's clock. */
function currentDate(): CalendarDate {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
}

const canvas = document.querySelector<HTMLCanvasElement>('#surface')!;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const camera = createCamera({
  range: YEAR_RANGE,
  today: currentDate(),
  viewport: { width: canvas.clientWidth, height: canvas.clientHeight },
  reducedMotion: () => reducedMotion.matches,
});

/** What was last drawn, and so what the user is pointing at. */
let scene: Scene;

const surface = createSurface(canvas, (viewport) => {
  const today = currentDate();
  camera.resize(viewport, today);
  if (camera.tick(performance.now())) surface.requestRedraw();
  scene = buildScene({ range: YEAR_RANGE, today, view: camera.view, viewport });
  return scene;
});

/** Makes a change to the camera and draws the result. */
function move(change: () => void): void {
  change();
  surface.requestRedraw();
}

listenForGestures(canvas, {
  onHold: () => camera.stop(),
  onDrag: (dx, dy) => move(() => camera.drag(dx, dy)),
  onPinch: (from, to, factor) => move(() => camera.pinch(from, to, factor)),
  onWheelZoom: (anchor, factor) => move(() => camera.wheelZoom(anchor, factor, performance.now())),
  onDoubleTap: (point) => {
    const hit = hitTest(scene, point);
    if (hit) move(() => camera.showMonth(hit.year, hit.month, performance.now()));
  },
});

document.querySelector('#today')!.addEventListener('click', () => {
  move(() => camera.showDate(currentDate(), performance.now()));
});

// A tab left open overnight must move its highlight.
document.addEventListener('visibilitychange', () => surface.requestRedraw());
