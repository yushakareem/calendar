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
import { type Category, readCategories } from './core/categories';
import { YEAR_RANGE } from './core/config';
import type { CalendarDate } from './core/dates';
import { type CalendarEvent, type EventRow, readRows } from './core/events';
import { sampleCategories, sampleRows } from './core/sample-events';
import { type Level, type Place, type Step, addDate, placeShown, stepAfterSaving, tapStep } from './core/levels';
import { type Scene, buildScene } from './core/scene';
import { type EventStore, createGuestStore } from './core/store';
import type { Point } from './core/view';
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
let categories: Category[] = [];
/** Whether the sheet's script is older than the calendar, and has no categories. */
let outdated = false;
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
/** The level and place it showed. */
let place: Place;

const surface = createSurface(canvas, (size) => {
  const today = currentDate();
  camera.resize(windowShape.next(size, camera.viewport), today);
  if (camera.tick(performance.now())) surface.requestRedraw();
  const { year, arrangement, view, viewport } = camera;
  scene = buildScene({ year, arrangement, today, view, viewport, events });
  place = placeShown(scene, camera, place?.level);
  yearControl.show(place);
  return scene;
});

/** Makes a change to the camera and draws the result. */
function move(change: () => void): void {
  change();
  surface.requestRedraw();
}

/** From a day to its month, from a month to the year. */
function goBack(): void {
  const now = performance.now();
  const up: Record<Level, () => void> = {
    year: () => {},
    month: () => camera.showWholeYear(now),
    day: () => camera.showMonth(place.month, now),
  };
  move(up[place.level]);
}

const yearControl = createYearControl(YEAR_RANGE, (year) => move(() => camera.showYear(year)), goBack);

/** The day the open form was asked for from a day, to stay on once it is saved. */
let formDay: CalendarDate | undefined;

const dialog = createEventDialog(
  YEAR_RANGE,
  (change) => {
    live?.apply(change);
    if (!change || !('saved' in change)) return;
    // What was just saved should be in front of the user.
    const step = stepAfterSaving(YEAR_RANGE, place, formDay, change.saved);
    if (step?.kind === 'day') move(() => camera.showDay(step.date, performance.now(), events));
    else if (step) move(() => camera.showYear(step.year));
  },
  () => ({ rows, categories, outdated }),
);

/** When a pointer last went down on the calendar, and whether that was too close to a move. */
let pressedAt = 0;
let pressedInMotion = false;

const clockTime = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Goes where a tap leads, or opens the form. */
function follow(step: Step): void {
  const now = performance.now();
  if (step.kind === 'month') return move(() => camera.showMonth(step.month, now));
  if (step.kind === 'day') return move(() => camera.showDay(step.date, now, events));
  if (!store || !loaded) return;
  formDay = step.date;
  if (step.kind === 'add') {
    dialog.openAdd(store, isoDate(step.date), step.time === undefined ? '' : clockTime(step.time));
  } else {
    const row = rows.find((r) => r.id?.trim() === step.eventId);
    if (row) dialog.openEdit(store, row);
  }
}

/** Each tap goes one level deeper; in a day it edits or adds. */
function tap(point: Point): void {
  if (!who || dialog.isOpen || pressedInMotion || pressedAt - dialog.closedAt < STRAY_PRESS_TIME) return;
  const step = tapStep(scene, camera, place.level, point, { today: currentDate(), range: YEAR_RANGE });
  if (step) follow(step);
}

listenForGestures(canvas, {
  onHold: () => {
    pressedAt = performance.now();
    pressedInMotion = camera.ignoresTaps(pressedAt);
    // A move on its way somewhere arrives; a drag or pinch takes over from it.
    if (!camera.flying) camera.stop();
  },
  onDrag: (dx, dy) => move(() => camera.drag(dx, dy)),
  onPinch: (from, to, factor) => move(() => camera.pinch(from, to, factor)),
  onWheelZoom: (anchor, factor) => move(() => camera.wheelZoom(anchor, factor, performance.now())),
  onTap: tap,
});

// Escape goes back a level. A form takes its own.
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || event.defaultPrevented || event.repeat || !who || dialog.isOpen) return;
  goBack();
});

document.querySelector('#today')!.addEventListener('click', () => {
  move(() => camera.showDate(currentDate(), performance.now()));
});

document.querySelector('#add')!.addEventListener('click', () => {
  if (!store) return;
  const date = addDate(place, currentDate(), YEAR_RANGE);
  formDay = place.level === 'day' ? date : undefined;
  dialog.openAdd(store, date ? isoDate(date) : '');
});

// A tab left open overnight must move its highlight.
document.addEventListener('visibilitychange', () => surface.requestRedraw());

/** The problems last listed, so that a panel the user has closed stays closed. */
let rowErrors = '[[],[]]';

function showRows(listed: EventRow[], listedCategories: Category[]): void {
  rows = listed;
  categories = listedCategories;
  const read = readRows(rows, categories);
  events = read.events;
  const { problems } = readCategories(categories);
  const errors = JSON.stringify([read.errors, problems]);
  if (errors !== rowErrors) showRowErrors(read.errors, problems);
  rowErrors = errors;
  dialog.update();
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
      if (state.status === 'ready') {
        outdated = !!state.outdated;
        dialog.update();
      }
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
  outdated = false;
  showRows([], []);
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
  onGuest: () => enter('guest', (guestStore ??= createGuestStore(sampleRows, sampleCategories))),
  onFamily: openFamilyCalendar,
});
document.querySelector('#leave')!.addEventListener('click', () => void leaveByChoice());
document.querySelector('#notice-ok')!.addEventListener('click', () => (notice.hidden = true));
entrance.show();
void entrance.resume();
