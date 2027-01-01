/**
 * The form that adds, edits and deletes an event, in any event store. Text from
 * rows only ever reaches the page as input values and text content.
 */
import { NO_CATEGORY, categoryKey, readCategories } from '../core/categories';
import type { YearRange } from '../core/config';
import { type FormErrors, type FormFields, checkForm, emptyForm, formFromRow } from '../core/event-form';
import { type EventRow, readRow } from '../core/events';
import { refusalText } from '../core/refusal-text';
import { type DeleteResult, type EventStore, type EventValues, type SaveResult, type StoreFailure, addOnce } from '../core/store';
import type { Change } from '../live-rows';
import { type CalendarData, createCategoryEditor } from './category-editor';
import { swatch } from './swatch';

export interface EventDialog {
  /** `startDate` is like 2027-01-03, or '' to leave it for the user. */
  openAdd(store: EventStore, startDate: string, startTime?: string): void;
  /** `row` as the store listed it. */
  openEdit(store: EventStore, row: EventRow): void;
  /** The store has listed something new. */
  update(): void;
  /** Closes it and drops the store and everything that was in the form. */
  forget(): void;
  readonly isOpen: boolean;
  /** When it last closed, on the clock of performance.now(). */
  readonly closedAt: number;
}

/** How long the form takes no taps after it opens, in milliseconds. */
const FRESH_TIME = 300;

type State = 'editing' | 'confirm-delete' | 'confirm-discard' | 'busy';

/** An id the sheet script accepts. (crypto.randomUUID needs HTTPS.) */
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

function failureText(failure: StoreFailure, action: 'save' | 'delete', category: string): string {
  switch (failure.reason) {
    case 'unknown_category':
      return `“${category}” is no longer a category: it was renamed or deleted elsewhere. Choose another and save.`;
    case 'not_found':
      return 'This event has been deleted elsewhere. Press Save to add it again.';
    case 'conflict':
      return `This event was changed elsewhere. ${action === 'save' ? 'Save' : 'Delete'} again to ${
        action === 'save' ? 'replace that version with yours' : 'delete it anyway'
      }.`;
    default:
      return `Could not ${action}. ${refusalText(failure)}`;
  }
}

/**
 * `onChanged` is called when the store's rows may no longer be what was listed,
 * with the change if the store confirmed one.
 */
export function createEventDialog(
  range: YearRange,
  onChanged: (change?: Change) => void,
  data: () => CalendarData,
): EventDialog {
  const dialog = document.querySelector<HTMLDialogElement>('#event-dialog')!;
  const find = <E extends HTMLElement = HTMLElement>(selector: string) => dialog.querySelector<E>(selector)!;
  const form = find<HTMLFormElement>('#event-form');
  const fieldset = find<HTMLFieldSetElement>('#event-fields');
  const input = (name: keyof FormFields) => form.elements.namedItem(name) as HTMLInputElement;
  const choices = find('#category-choices');
  const categoryNote = find('#category-note');
  const editCategories = find<HTMLButtonElement>('#edit-categories');
  const categoryView = find<HTMLFormElement>('#category-view');
  const save = find<HTMLButtonElement>('#save');
  const remove = find<HTMLButtonElement>('#delete');
  const confirmRemove = find<HTMLButtonElement>('#confirm-delete');
  const showCurrent = find<HTMLButtonElement>('#show-current');
  const message = find('#form-message');

  for (const name of ['startDate', 'endDate'] as const) {
    input(name).min = `${range.firstYear}-01-01`;
    input(name).max = `${range.lastYear}-12-31`;
  }

  let store: EventStore | undefined;
  /** The row being edited, as last seen; absent while adding. */
  let seen: EventRow | undefined;
  /** The id of the event being added, the same for every retry. */
  let addId = '';
  /** What has been sent to add it. */
  let tried: EventValues[] = [];
  /** Counts what `forget` has thrown away, so that a late answer is not acted on. */
  let session = 0;
  /** The fields as they were filled in. */
  let initial: FormFields = emptyForm();
  /** The choices on show, as text, to tell whether they differ. */
  let offered = '';
  let state: State = 'editing';
  let opener: HTMLElement | undefined;
  let closedAt = -Infinity;
  let closing = false;

  const read = (): FormFields => ({
    title: input('title').value,
    startDate: input('startDate').value,
    endDate: input('endDate').value,
    startTime: input('startTime').value,
    hours: input('hours').value,
    minutes: input('minutes').value,
    category: choices.querySelector<HTMLInputElement>(':checked')?.value ?? '',
  });

  /** A half-typed date, time or number reads as '', which must not pass for empty. */
  const incomplete = (name: keyof FormFields) => input(name).validity.badInput;

  const values = (fields: FormFields) => JSON.stringify({ ...fields, category: categoryKey(fields.category) });
  const isDirty = () =>
    values(read()) !== values(initial) ||
    (['startDate', 'endDate', 'startTime', 'hours', 'minutes'] as const).some(incomplete);

  function fill(fields: FormFields): void {
    form.reset();
    for (const name of ['title', 'startDate', 'endDate', 'startTime', 'hours', 'minutes'] as const) {
      input(name).value = fields[name];
    }
    offer(fields.category);
    initial = read();
    showErrors({});
    updateTimed();
  }

  /** The category a choice differs from if the user has made one. */
  const basis = () => categoryKey(seen?.category === '-' ? '' : seen?.category);
  const untouched = () => categoryKey(read().category) === basis();

  /** Lists the categories, with `chosen` selected even if it is not among them. */
  function offer(chosen: string): void {
    const { list } = readCategories(data().categories);
    const key = categoryKey(chosen);
    const listed = !key || list.some((c) => categoryKey(c.name) === key);
    const options = [
      { value: '', text: NO_CATEGORY, colour: 'grey' as const },
      ...list.map((c) => ({ value: c.name, text: c.name, colour: c.colour })),
      // Typed into the sheet, or renamed or deleted elsewhere: kept until another is chosen.
      ...(listed ? [] : [{ value: chosen, text: `${chosen} (not in the list)`, colour: 'grey' as const }]),
    ];
    const text = JSON.stringify(options);
    if (text !== offered) {
      offered = text;
      const focused = choices.contains(document.activeElement);
      choices.replaceChildren(...options.map((o) => swatch('category', o.value, o.text, o.colour)));
      if (focused) editCategories.focus();
    }
    for (const input of choices.querySelectorAll('input')) input.checked = categoryKey(input.value) === key;
    categoryNote.hidden = listed;
    categoryNote.textContent = listed
      ? ''
      : key === basis()
        ? `“${chosen}” is not in the list of categories. It is kept unless you choose another.`
        : `“${chosen}” is no longer in the list. Choose a category.`;
  }

  /**
   * The categories, or the event's own, have changed. While the user has not
   * chosen one, the choice follows the event.
   */
  function update(): void {
    if (!dialog.open) return;
    editor.update();
    const follows = !!seen && untouched();
    const now = follows ? data().rows.find((row) => row.id === seen!.id) : undefined;
    if (now && (now.category ?? '') !== (seen!.category ?? '')) {
      seen = { ...seen, category: now.category };
      initial = { ...initial, category: now.category ?? '' };
      offer(now.category ?? '');
    } else offer(read().category);
  }

  /** A category has been renamed or deleted here, and the form goes with it. */
  function renamed(from: string, to: string): void {
    const moved = (name: string | undefined) => (categoryKey(name) === categoryKey(from) ? to : (name ?? ''));
    const chosen = moved(read().category);
    if (seen) seen = { ...seen, category: moved(seen.category) };
    initial = { ...initial, category: moved(initial.category) };
    // The new name is not in the list until the change is applied.
    offer(chosen);
    categoryNote.hidden = true;
  }

  /** The second tap of a double tap must not press anything that has just appeared. */
  function guard(): void {
    dialog.classList.add('fresh');
    window.setTimeout(() => dialog.classList.remove('fresh'), FRESH_TIME);
  }

  function showCategories(visible: boolean): void {
    form.hidden = visible;
    categoryView.hidden = !visible;
    dialog.setAttribute('aria-labelledby', visible ? 'category-heading' : 'event-heading');
    dialog.scrollTop = 0;
  }

  const editor = createCategoryEditor(categoryView, {
    data,
    onRenamed: renamed,
    onChanged,
    onShown: guard,
    onDone: () => {
      showCategories(false);
      guard();
      offer(read().category);
      editCategories.focus();
    },
  });

  editCategories.addEventListener('click', () => {
    if (state !== 'editing') return;
    showCategories(true);
    editor.show(store!);
  });

  /** An end date makes the event all-day. */
  function updateTimed(): void {
    const allDay = !!input('endDate').value || incomplete('endDate');
    for (const name of ['startTime', 'hours', 'minutes'] as const) input(name).disabled = allDay;
    find<HTMLButtonElement>('[data-clear="startTime"]').disabled = allDay;
    for (const field of dialog.querySelectorAll('.timed')) field.classList.toggle('off', allDay);
    find('#all-day-note').hidden = !allDay;
  }

  function showError(name: string, text: string): void {
    const note = find(`[data-error="${name}"]`);
    note.textContent = text;
    note.hidden = !text;
    for (const control of dialog.querySelectorAll(`[data-field="${name}"]`)) {
      control.setAttribute('aria-invalid', `${!!text}`);
      if (text) control.setAttribute('aria-describedby', note.id);
      else control.removeAttribute('aria-describedby');
    }
  }

  function showErrors(errors: FormErrors): void {
    for (const name of ['title', 'startDate', 'endDate', 'startTime', 'duration'] as const) {
      showError(name, errors[name] ?? '');
    }
    dialog.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus();
  }

  function say(text: string): void {
    message.textContent = text;
    message.hidden = !text;
    showCurrent.hidden = true;
  }

  function setState(next: State): void {
    state = next;
    // Nothing can be typed, and Enter cannot save, while a question is open.
    fieldset.disabled = next !== 'editing';
    for (const row of dialog.querySelectorAll<HTMLElement>('[data-actions]')) {
      row.hidden = row.dataset.actions !== (next === 'busy' ? 'editing' : next);
    }
    for (const button of dialog.querySelectorAll<HTMLButtonElement>('#form-footer button')) {
      button.disabled = next === 'busy';
    }
    form.setAttribute('aria-busy', `${next === 'busy'}`);
    if (next !== 'busy') {
      save.textContent = 'Save';
      remove.textContent = 'Delete';
    }
  }

  function setRow(row: EventRow | undefined): void {
    const follows = !!row && dialog.open && untouched();
    seen = row;
    if (follows) {
      initial = { ...initial, category: row.category ?? '' };
      offer(row.category ?? '');
    }
    find('#event-heading').textContent = row ? 'Edit event' : 'Add event';
    remove.hidden = !row;
    if (!row) {
      addId = newId();
      tried = [];
    }
  }

  function open(next: EventStore, row: EventRow | undefined, fields: FormFields): void {
    if (dialog.open) return;
    store = next;
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    editor.reset();
    showCategories(false);
    setRow(row);
    setState('editing');
    say(data().outdated ? refusalText({ reason: 'outdated_script' }) : '');
    fill(fields);
    fitToViewport();
    dialog.showModal();
    guard();
    dialog.scrollTop = 0;
    input('title').focus();
  }

  function close(): void {
    closing = true;
    dialog.close();
  }

  /** Closes, unless that would lose what was typed: then asks first. */
  function requestClose(): void {
    if (state === 'busy') return;
    if (state !== 'editing') back();
    else if (isDirty()) {
      setState('confirm-discard');
      find('[data-actions="confirm-discard"] [data-back]').focus();
    } else close();
  }

  function back(): void {
    setState('editing');
    input('title').focus();
  }

  /** Shows the busy state while the store works, then the outcome. */
  async function change<R extends SaveResult | DeleteResult>(action: 'save' | 'delete', run: () => Promise<R>): Promise<void> {
    const button = action === 'save' ? save : remove;
    say('');
    setState('busy');
    button.textContent = action === 'save' ? 'Saving…' : 'Deleting…';
    const from = session;
    const row = seen;
    let result: SaveResult | DeleteResult;
    try {
      result = await run();
    } catch (error) {
      console.error(error);
      result = { ok: false, reason: 'temporary' };
    }
    if (from !== session) return;
    setState('editing');
    if (result.ok) {
      close();
      onChanged('row' in result ? { saved: result.row } : { removed: row! });
      return;
    }
    say(failureText(result, action, read().category));
    if (result.reason === 'conflict') {
      // Also when adding: an earlier try arrived, and has been changed since.
      setRow(result.current);
      // A version the rules cannot read would show as an empty form.
      showCurrent.hidden = !readRow(result.current).ok;
    }
    if (result.reason === 'not_found') setRow(undefined);
    if (result.reason !== 'temporary') onChanged();
    (result.reason === 'not_found' ? save : button).focus();
  }

  function add(values: EventValues): Promise<SaveResult> {
    const earlier = [...tried];
    tried.push(values);
    return addOnce(store!, addId, values, earlier);
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (state !== 'editing') return;
    const checked = checkForm(read(), range);
    const errors: FormErrors = checked.ok ? {} : { ...checked.errors };
    if (incomplete('startDate')) errors.startDate = 'Enter a complete date that exists.';
    if (incomplete('endDate')) errors.endDate = 'Enter a complete date that exists, or clear it.';
    else if (!input('endDate').value) {
      if (incomplete('startTime')) errors.startTime = 'Enter a complete time, or clear it.';
      if (incomplete('hours') || incomplete('minutes')) errors.duration = 'Enter the duration in numbers.';
    }
    showErrors(errors);
    if (!checked.ok || Object.keys(errors).length) return;
    const { values: sent } = checked;
    const row = seen;
    void change('save', () => (row ? store!.edit(row, sent) : add(sent)));
  });

  form.addEventListener('input', (event) => {
    const { field } = (event.target as HTMLElement).dataset;
    if (field) showError(field, '');
    updateTimed();
  });
  form.addEventListener('change', updateTimed);

  for (const button of dialog.querySelectorAll<HTMLButtonElement>('[data-clear]')) {
    const name = button.dataset.clear as 'endDate' | 'startTime';
    button.addEventListener('click', () => {
      input(name).value = '';
      showError(name, '');
      updateTimed();
      input(name).focus();
    });
  }

  remove.addEventListener('click', () => {
    setState('confirm-delete');
    find('[data-actions="confirm-delete"] [data-back]').focus();
  });
  confirmRemove.addEventListener('click', () => {
    const row = seen;
    if (state === 'confirm-delete' && row) void change('delete', () => store!.delete(row));
  });
  showCurrent.addEventListener('click', () => {
    if (seen) fill(formFromRow(seen));
    say('');
    input('title').focus();
  });
  for (const button of dialog.querySelectorAll('[data-back]')) button.addEventListener('click', back);
  find('#cancel').addEventListener('click', requestClose);
  find('#discard').addEventListener('click', close);

  function escape(): void {
    if (categoryView.hidden) requestClose();
    else editor.back();
  }

  // Escape is taken at the key: a browser may not let a second "cancel" be refused.
  dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    escape();
  });
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    escape();
  });
  dialog.addEventListener('close', () => {
    // Closed by the browser, not by us: nothing typed may be lost that way.
    if (!closing) return dialog.showModal();
    closing = false;
    closedAt = performance.now();
    if (opener?.isConnected) opener.focus();
  });

  function fitToViewport(): void {
    const visible = window.visualViewport;
    if (!visible) return;
    dialog.style.setProperty('--visible-top', `${visible.offsetTop}px`);
    dialog.style.setProperty('--visible-bottom', `${Math.max(window.innerHeight - visible.offsetTop - visible.height, 0)}px`);
    dialog.style.setProperty('--visible-height', `${visible.height}px`);
  }
  window.visualViewport?.addEventListener('resize', fitToViewport);
  window.visualViewport?.addEventListener('scroll', fitToViewport);

  return {
    openAdd: (next, startDate, startTime = '') => open(next, undefined, { ...emptyForm(startDate), startTime }),
    openEdit: (next, row) => open(next, row, formFromRow(row)),
    update,
    forget() {
      session++;
      editor.reset();
      if (dialog.open) close();
      store = seen = opener = undefined;
      tried = [];
      initial = emptyForm();
      offered = '';
      choices.replaceChildren();
      categoryNote.textContent = '';
      form.reset();
    },
    get isOpen() {
      return dialog.open;
    },
    get closedAt() {
      // `close` is reported a moment late.
      return closing ? performance.now() : closedAt;
    },
  };
}
