import { createEntrance } from './browser/entrance';
import { createEventDialog } from './browser/event-dialog';
import { listenForGestures } from './browser/gestures';
import { showRowErrors } from './browser/row-errors';
import { createSurface } from './browser/surface';
import { createCamera } from './core/camera';
import { YEAR_RANGE } from './core/config';
import type { CalendarDate } from './core/dates';
import { type CalendarEvent, type EventRow, readRows } from './core/events';
import { sampleRows } from './core/sample-events';
import { type Scene, buildScene, hitTest } from './core/scene';
import { type EventStore, createGuestStore } from './core/store';
import type { Point } from './core/view';

/** The date on this device's clock. */
function currentDate(): CalendarDate {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
}

/** A day cell narrower than this on screen, in pixels, is too small to pick out with a finger. */
const SMALLEST_TAPPABLE_DAY = 40;
/** A press this soon after the form closes is a stray second click on the button that closed it. */
const STRAY_PRESS_TIME = 500;

/** The store of whoever has entered; none at the entrance. */
let store: EventStore | undefined;
/** The store's rows as last listed: what the user has seen. */
let rows: EventRow[] = [];
let events: CalendarEvent[] = [];

const canvas = document.querySelector<HTMLCanvasElement>('#surface')!;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const camera = createCamera({
  range: YEAR_RANGE,
  today: currentDate(),
  viewport: { width: canvas.clientWidth, height: canvas.clientHeight },
  reducedMotion: () => reducedMotion.matches,
});

const isoDate = ({ year, month, day }: CalendarDate) =>
  `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

/** What was last drawn, and so what the user is pointing at. */
let scene: Scene;

const surface = createSurface(canvas, (viewport) => {
  const today = currentDate();
  camera.resize(viewport, today);
  if (camera.tick(performance.now())) surface.requestRedraw();
  scene = buildScene({ range: YEAR_RANGE, today, view: camera.view, viewport, events });
  return scene;
});

/** Makes a change to the camera and draws the result. */
function move(change: () => void): void {
  change();
  surface.requestRedraw();
}

const dialog = createEventDialog(YEAR_RANGE, () => void refresh());

/** When a pointer last went down on the calendar. */
let pressedAt = 0;

/** A tap opens the form for what is under it, or first comes close enough to tell what that is. */
function tap(point: Point): void {
  if (!store || dialog.isOpen || pressedAt - dialog.closedAt < STRAY_PRESS_TIME) return;
  const hit = hitTest(scene, point);
  if (!hit) return;
  const { year, month, date, eventId } = hit;
  // Every day cell on the surface is the same size.
  if (scene.months[0].days[0].rect.width < SMALLEST_TAPPABLE_DAY) {
    move(() => camera.showMonth(year, month, performance.now()));
  } else if (eventId) {
    const row = rows.find((r) => r.id?.trim() === eventId);
    if (row) dialog.openEdit(store, row);
  } else if (date) {
    dialog.openAdd(store, isoDate(date));
  }
}

listenForGestures(canvas, {
  onHold: () => {
    pressedAt = performance.now();
    camera.stop();
  },
  onDrag: (dx, dy) => move(() => camera.drag(dx, dy)),
  onPinch: (from, to, factor) => move(() => camera.pinch(from, to, factor)),
  onWheelZoom: (anchor, factor) => move(() => camera.wheelZoom(anchor, factor, performance.now())),
  onTap: tap,
  onDoubleTap: (point) => {
    const hit = hitTest(scene, point);
    if (hit) move(() => camera.showMonth(hit.year, hit.month, performance.now()));
  },
});

document.querySelector('#today')!.addEventListener('click', () => {
  move(() => camera.showDate(currentDate(), performance.now()));
});

document.querySelector('#add')!.addEventListener('click', () => {
  if (!store) return;
  const today = currentDate();
  const covered = today.year >= YEAR_RANGE.firstYear && today.year <= YEAR_RANGE.lastYear;
  dialog.openAdd(store, covered ? isoDate(today) : '');
});

// A tab left open overnight must move its highlight.
document.addEventListener('visibilitychange', () => surface.requestRedraw());

/** Lists the store again and draws what it holds. */
async function refresh(): Promise<void> {
  const from = store;
  const listed = from ? await from.list() : [];
  // The user may have left, or entered elsewhere, while the list was on its way.
  if (from !== store) return;
  rows = listed;
  const read = readRows(rows);
  events = read.events;
  showRowErrors(read.errors);
  surface.requestRedraw();
}

const controls = document.querySelector<HTMLElement>('#controls')!;
const mode = document.querySelector<HTMLElement>('#mode')!;

/** Shows the calendar with a store's events, under the name of the way in. */
function enter(next: EventStore, label: string): void {
  store = next;
  document.querySelector('#mode-label')!.textContent = label;
  entrance.hide();
  controls.hidden = mode.hidden = false;
  void refresh();
}

/** Back to the entrance, with nothing left on the calendar. */
function leave(): void {
  store = undefined;
  controls.hidden = mode.hidden = true;
  void refresh();
  entrance.show();
}

// Made on first use, then kept while the tab is open; a reload starts afresh.
let guestStore: EventStore | undefined;
const entrance = createEntrance({
  onGuest: () => enter((guestStore ??= createGuestStore(sampleRows)), 'Guest demo'),
});
document.querySelector('#leave')!.addEventListener('click', leave);
entrance.show();
