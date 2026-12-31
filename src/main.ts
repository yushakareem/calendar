import { showRowErrors } from './browser/row-errors';
import { createSurface } from './browser/surface';
import { YEAR_RANGE } from './core/config';
import type { CalendarDate } from './core/dates';
import { type CalendarEvent, readRows } from './core/events';
import { sampleRows } from './core/sample-events';
import { buildScene, openingView } from './core/scene';
import { createGuestStore } from './core/store';

/** The date on this device's clock. */
function currentDate(): CalendarDate {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
}

const store = createGuestStore(sampleRows);
let events: CalendarEvent[] = [];

const surface = createSurface(document.querySelector<HTMLCanvasElement>('#surface')!, (viewport) => {
  const today = currentDate();
  return buildScene({ range: YEAR_RANGE, today, view: openingView(YEAR_RANGE, today, viewport), events });
});

// A tab left open overnight must move its highlight.
document.addEventListener('visibilitychange', () => surface.requestRedraw());

void store.list().then((rows) => {
  const read = readRows(rows);
  events = read.events;
  showRowErrors(read.errors);
  surface.requestRedraw();
});
