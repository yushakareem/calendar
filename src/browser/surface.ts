/** Owns the canvas: its size, its pixel density and when it is redrawn. */
import type { Scene } from '../core/scene';
import type { Viewport } from '../core/view';
import { drawScene } from './draw';

export interface Surface {
  /** Draws on the next screen frame; repeated calls before then draw once. */
  requestRedraw(): void;
}

export function createSurface(canvas: HTMLCanvasElement, render: (viewport: Viewport) => Scene): Surface {
  const context = canvas.getContext('2d')!;
  let frame = 0;

  function draw(): void {
    frame = 0;
    const viewport = { width: canvas.clientWidth, height: canvas.clientHeight };
    // The backing store holds device pixels, so that text stays sharp.
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(viewport.width * ratio);
    const height = Math.round(viewport.height * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawScene(context, viewport, render(viewport));
  }

  function requestRedraw(): void {
    frame ||= requestAnimationFrame(draw);
  }

  // Moving to another screen or zooming the browser changes the pixel density
  // without necessarily changing the canvas size.
  function watchDensity(): void {
    const current = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    current.addEventListener('change', () => (requestRedraw(), watchDensity()), { once: true });
  }

  new ResizeObserver(requestRedraw).observe(canvas);
  watchDensity();
  requestRedraw();

  return { requestRedraw };
}
