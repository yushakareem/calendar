import { createSurface } from './browser/surface';
import { YEAR_RANGE } from './core/config';
import type { CalendarDate } from './core/dates';
import { buildScene, openingView } from './core/scene';

/** The date on this device's clock. */
function currentDate(): CalendarDate {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
}

const surface = createSurface(document.querySelector<HTMLCanvasElement>('#surface')!, (viewport) => {
  const today = currentDate();
  return buildScene({ range: YEAR_RANGE, today, view: openingView(YEAR_RANGE, today, viewport) });
});

// A tab left open overnight must move its highlight.
document.addEventListener('visibilitychange', () => surface.requestRedraw());
