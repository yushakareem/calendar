import { createEntrance } from './browser/entrance';
import { createEventDialog } from './browser/event-dialog';
import { listenForGestures } from './browser/gestures';
import { indexedDbStorage } from './browser/key-storage';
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
import { openFamilyStore } from './family-store';
import type { Connection } from './lock/connection-lock';
import { createFamilyAccess, fetchLockFile } from './lock/family-access';

/** The date on this device's clock. */
function currentDate(): CalendarDate {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
}

/** A day cell narrower than this on screen, in pixels, is too small to pick out with a finger. */
const SMALLEST_TAPPABLE_DAY = 40;
/** A press this soon after the form closes is a stray second click on the button that closed it. */
const STRAY_PRESS_TIME = 500;

/** Who is using the calendar; nobody at the entrance. */
let who: 'guest' | 'family' | undefined;
/** Where their events are. None at the entrance, nor for the family until #11. */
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
  if (!who || dialog.isOpen || pressedAt - dialog.closedAt < STRAY_PRESS_TIME) return;
  const hit = hitTest(scene, point);
  if (!hit) return;
  const { year, month, date, eventId } = hit;
  // Every day cell on the surface is the same size.
  if (scene.months[0].days[0].rect.width < SMALLEST_TAPPABLE_DAY) {
    move(() => camera.showMonth(year, month, performance.now()));
  } else if (!store) {
    return;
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
const addButton = document.querySelector<HTMLElement>('#add')!;
const mode = document.querySelector<HTMLElement>('#mode')!;
const notice = document.querySelector<HTMLElement>('#notice')!;

const WAYS_IN = {
  guest: { label: 'Guest demo', leave: 'Exit' },
  family: { label: 'Yusha Family', leave: 'Lock' },
};
const NOT_CONNECTED =
  'Unlocked, but the connection to the sheet is not built yet. No events are shown, and none can be added.';
const NOT_REMEMBERED = 'This device could not remember you, so it will ask for the password next time.';
const NOT_FORGOTTEN =
  "This device could not remove the remembered key. To be sure, clear this site's data in the browser settings.";

/** Shows the calendar with a store's events, under the name of the way in. */
function enter(as: 'guest' | 'family', next: EventStore | undefined, remarks: string[] = []): void {
  who = as;
  store = next;
  mode.dataset.who = as;
  // Says so for as long as it is true, after the notice has been put away.
  const unconnected = as === 'family' && !next ? '\nnot connected' : '';
  document.querySelector('#mode-label')!.textContent = WAYS_IN[as].label + unconnected;
  document.querySelector('#leave')!.textContent = WAYS_IN[as].leave;
  document.querySelector('#notice-text')!.textContent = remarks.join('\n');
  notice.hidden = remarks.length === 0;
  addButton.hidden = !next;
  entrance.hide();
  controls.hidden = mode.hidden = false;
  void refresh();
}

/** The one place the unlocked connection goes. Nothing else here keeps it. */
function openFamilyCalendar(connection: Connection, notRemembered: boolean): void {
  const family = openFamilyStore(connection);
  enter('family', family, [...(family ? [] : [NOT_CONNECTED]), ...(notRemembered ? [NOT_REMEMBERED] : [])]);
}

/** Back to the entrance, with nothing left on the calendar. */
async function leave(): Promise<void> {
  const left = who;
  who = store = undefined;
  rows = [];
  events = [];
  dialog.forget();
  controls.hidden = mode.hidden = notice.hidden = true;
  void refresh();
  showRowErrors([]);
  entrance.show();
  // Locking also forgets this device.
  if (left === 'family' && !(await access.lock()) && !who) entrance.show(NOT_FORGOTTEN);
}

const access = createFamilyAccess({
  // Fetched rather than built in, so that a new password applies as soon as it is published.
  loadFile: () => fetchLockFile(`${import.meta.env.BASE_URL}connection.lock.json`),
  storage: indexedDbStorage(),
});

// Made on first use, then kept while the tab is open; a reload starts afresh.
let guestStore: EventStore | undefined;
const entrance = createEntrance({
  access,
  onGuest: () => enter('guest', (guestStore ??= createGuestStore(sampleRows))),
  onFamily: openFamilyCalendar,
});
document.querySelector('#leave')!.addEventListener('click', () => void leave());
document.querySelector('#notice-ok')!.addEventListener('click', () => (notice.hidden = true));
entrance.show();
void entrance.resume();
