import { createEntrance } from './browser/entrance';
import { createEventDialog } from './browser/event-dialog';
import { listenForGestures } from './browser/gestures';
import { indexedDbStorage } from './browser/key-storage';
import { createLockSignal } from './browser/lock-signal';
import { beforeUse, browserPage } from './browser/page-events';
import { showRowErrors } from './browser/row-errors';
import { createSurface } from './browser/surface';
import { createSyncStatus } from './browser/sync-status';
import { watchWindow } from './browser/window-shape';
import { createYearControl } from './browser/year-control';
import { createCamera } from './core/camera';
import { YEAR_RANGE } from './core/config';
import type { CalendarDate } from './core/dates';
import { type CalendarEvent, type EventRow, readRows } from './core/events';
import { sampleRows } from './core/sample-events';
import { type Scene, buildScene, hitTest } from './core/scene';
import { type EventStore, createGuestStore } from './core/store';
import type { Point } from './core/view';
import { yearAfterSaving } from './core/years';
import { openFamilyStore } from './family-store';
import { type LiveRows, createLiveRows } from './live-rows';
import type { Connection } from './lock/connection-lock';
import { createFamilyAccess, fetchLockFile } from './lock/family-access';
import type { SheetStore } from './sheet-store';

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
/** Where their events are; nowhere at the entrance. */
let store: EventStore | undefined;
/** The same store when it is the family's sheet, to be disposed of on leaving. */
let sheet: SheetStore | undefined;
/** Keeps `rows` up to date with the store. */
let live: LiveRows | undefined;
/** Whether the store's rows have arrived; until then nothing is opened or added. */
let loaded = false;
/** The store's rows as last listed: what the user has seen. */
let rows: EventRow[] = [];
let events: CalendarEvent[] = [];

const canvas = document.querySelector<HTMLCanvasElement>('#surface')!;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const windowShape = watchWindow(() => surface.requestRedraw());
const canvasSize = () => ({ width: canvas.clientWidth, height: canvas.clientHeight });
const camera = createCamera({
  range: YEAR_RANGE,
  today: currentDate(),
  viewport: windowShape.next(canvasSize()),
  reducedMotion: () => reducedMotion.matches,
});

const isoDate = ({ year, month, day }: CalendarDate) =>
  `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

/** What was last drawn, and so what the user is pointing at. */
let scene: Scene;

const surface = createSurface(canvas, (size) => {
  const today = currentDate();
  camera.resize(windowShape.next(size, camera.viewport), today);
  if (camera.tick(performance.now())) surface.requestRedraw();
  const { year, arrangement, view, viewport } = camera;
  yearControl.show(year);
  scene = buildScene({ year, arrangement, today, view, viewport, events });
  return scene;
});

/** Makes a change to the camera and draws the result. */
function move(change: () => void): void {
  change();
  surface.requestRedraw();
}

const yearControl = createYearControl(YEAR_RANGE, (year) => move(() => camera.showYear(year)));

const dialog = createEventDialog(YEAR_RANGE, (change) => {
  live?.apply(change);
  // What was just saved should be in front of the user.
  if (change && 'saved' in change) {
    move(() => camera.showYear(yearAfterSaving(YEAR_RANGE, camera.year, change.saved)));
  }
});

/** When a pointer last went down on the calendar. */
let pressedAt = 0;

/** A tap opens the form for what is under it, or first comes close enough to tell what that is. */
function tap(point: Point): void {
  if (!who || dialog.isOpen || pressedAt - dialog.closedAt < STRAY_PRESS_TIME) return;
  const hit = hitTest(scene, point);
  if (!hit) return;
  const { month, date, eventId } = hit;
  // Every day cell on the surface is the same size. A short window's month may
  // be no larger than this, and then there is nothing closer to go to.
  if (scene.months[0].days[0].rect.width < SMALLEST_TAPPABLE_DAY && camera.comesCloser(month)) {
    move(() => camera.showMonth(month, performance.now()));
  } else if (!store || !loaded) {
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
    if (hit) move(() => camera.showMonth(hit.month, performance.now()));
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

/** The problems last listed, so that a panel the user has closed stays closed. */
let rowErrors = '[]';

function showRows(listed: EventRow[]): void {
  rows = listed;
  const read = readRows(rows);
  events = read.events;
  const errors = JSON.stringify(read.errors);
  if (errors !== rowErrors) showRowErrors(read.errors);
  rowErrors = errors;
  surface.requestRedraw();
}

const showSync = createSyncStatus(() => live?.retry());

const controls = document.querySelector<HTMLElement>('#controls')!;
const addButton = document.querySelector<HTMLElement>('#add')!;
const mode = document.querySelector<HTMLElement>('#mode')!;
const notice = document.querySelector<HTMLElement>('#notice')!;

const WAYS_IN = {
  guest: { label: 'Guest demo', leave: 'Exit' },
  family: { label: 'Yusha Family', leave: 'Lock' },
};
const NOT_REMEMBERED = 'This device could not remember you, so it will ask for the password next time.';
const NOT_FORGOTTEN =
  "This device could not remove the remembered key. To be sure, clear this site's data in the browser settings.";

/** Shows the calendar with a store's events, under the name of the way in. */
function enter(as: 'guest' | 'family', next: EventStore, remarks: string[] = []): void {
  who = as;
  store = next;
  // Guest events are in this tab; only the family's can change elsewhere or fail to arrive.
  const family = as === 'family';
  mode.dataset.who = as;
  document.querySelector('#mode-label')!.textContent = WAYS_IN[as].label;
  document.querySelector('#leave')!.textContent = WAYS_IN[as].leave;
  document.querySelector('#notice-text')!.textContent = remarks.join('\n');
  notice.hidden = remarks.length === 0;
  loaded = !family;
  addButton.hidden = !loaded;
  entrance.hide();
  controls.hidden = mode.hidden = yearControl.element.hidden = false;
  live = createLiveRows({
    store: next,
    onRows: showRows,
    onState: (state) => {
      if (!family) return;
      loaded ||= state.status === 'ready';
      addButton.hidden = !loaded;
      showSync(state);
    },
    page: family ? browserPage : undefined,
    mayRefresh: () => !lockIfLapsed(),
  });
  live.start();
}

/** The one place the unlocked connection goes. Nothing else here keeps it. */
function openFamilyCalendar(connection: Connection, notRemembered: boolean): void {
  sheet = openFamilyStore(connection);
  enter('family', sheet, notRemembered ? [NOT_REMEMBERED] : []);
}

/** Back to the entrance, with nothing left on the calendar or in progress. */
function leave(): void {
  live?.dispose();
  sheet?.dispose();
  who = store = sheet = live = undefined;
  dialog.forget();
  controls.hidden = mode.hidden = notice.hidden = yearControl.element.hidden = true;
  showSync();
  showRows([]);
  entrance.show();
}

/** The user's own "Exit" or "Lock". Locking also forgets this device, and locks its other tabs. */
async function leaveByChoice(): Promise<void> {
  const left = who;
  leave();
  if (left !== 'family') return;
  tellOtherTabs();
  if (!(await access.lock()) && !who) entrance.show(NOT_FORGOTTEN);
}

/** A remembered tab left open past its 30 days locks itself. True if it just has. */
function lockIfLapsed(): boolean {
  if (who !== 'family' || !access.lapsed()) return false;
  leave();
  // Lets straight back in if another tab has since remembered the device again.
  void entrance.resume();
  return true;
}

const tellOtherTabs = createLockSignal(() => {
  entrance.stopResume();
  if (who === 'family') leave();
});
beforeUse(lockIfLapsed);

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
document.querySelector('#leave')!.addEventListener('click', () => void leaveByChoice());
document.querySelector('#notice-ok')!.addEventListener('click', () => (notice.hidden = true));
entrance.show();
void entrance.resume();
