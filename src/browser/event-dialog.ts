/**
 * The form that adds, edits and deletes an event, in any event store. Text from
 * rows only ever reaches the page as input values and text content.
 */
import type { YearRange } from '../core/config';
import { type FormErrors, type FormFields, checkForm, emptyForm, formFromRow } from '../core/event-form';
import { type EventRow, readRow } from '../core/events';
import { refusalText } from '../core/refusal-text';
import { type DeleteResult, type EventStore, type EventValues, type SaveResult, type StoreFailure, addOnce } from '../core/store';
import type { Change } from '../live-rows';

export interface EventDialog {
  /** `startDate` is like 2027-01-03, or '' to leave it for the user. */
  openAdd(store: EventStore, startDate: string, startTime?: string): void;
  /** `row` as the store listed it. */
  openEdit(store: EventStore, row: EventRow): void;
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

function failureText(failure: StoreFailure, action: 'save' | 'delete'): string {
  switch (failure.reason) {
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
export function createEventDialog(range: YearRange, onChanged: (change?: Change) => void): EventDialog {
  const dialog = document.querySelector<HTMLDialogElement>('#event-dialog')!;
  const find = <E extends HTMLElement = HTMLElement>(selector: string) => dialog.querySelector<E>(selector)!;
  const form = find<HTMLFormElement>('#event-form');
  const fieldset = find<HTMLFieldSetElement>('#event-fields');
  const input = (name: keyof FormFields) => form.elements.namedItem(name) as HTMLInputElement;
  const colours = form.elements.namedItem('colour') as RadioNodeList;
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
  let initial = '';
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
    colour: colours.value as FormFields['colour'],
  });

  /** A half-typed date, time or number reads as '', which must not pass for empty. */
  const incomplete = (name: keyof FormFields) => input(name).validity.badInput;

  const isDirty = () =>
    JSON.stringify(read()) !== initial ||
    (['startDate', 'endDate', 'startTime', 'hours', 'minutes'] as const).some(incomplete);

  function fill(fields: FormFields): void {
    form.reset();
    for (const name of ['title', 'startDate', 'endDate', 'startTime', 'hours', 'minutes'] as const) {
      input(name).value = fields[name];
    }
    colours.value = fields.colour;
    initial = JSON.stringify(read());
    showErrors({});
    updateTimed();
  }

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
    seen = row;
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
    setRow(row);
    setState('editing');
    say('');
    fill(fields);
    fitToViewport();
    dialog.showModal();
    // The second tap of a double tap must not press anything that has just appeared.
    dialog.classList.add('fresh');
    window.setTimeout(() => dialog.classList.remove('fresh'), FRESH_TIME);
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
    say(failureText(result, action));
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
    const { values } = checked;
    const row = seen;
    void change('save', () => (row ? store!.edit(row, values) : add(values)));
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

  // Escape is taken at the key: a browser may not let a second "cancel" be refused.
  dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    requestClose();
  });
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    requestClose();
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
    forget() {
      session++;
      if (dialog.open) close();
      store = seen = opener = undefined;
      tried = [];
      initial = '';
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
