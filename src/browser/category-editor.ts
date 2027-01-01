/**
 * The view, inside the event form's dialog, that adds, renames, recolours and
 * deletes categories. Names only ever reach the page as input values and text.
 */
import {
  COLOURS,
  type Category,
  type Colour,
  categoryKey,
  checkCategory,
  countIn,
  nextColour,
  readCategories,
} from '../core/categories';
import type { EventRow } from '../core/events';
import { refusalText } from '../core/refusal-text';
import type { CategoryFailure, CategoryResult, EventStore } from '../core/store';
import type { Change } from '../live-rows';
import { property, swatch } from './swatch';

/** What the store last listed. */
export interface CalendarData {
  rows: readonly EventRow[];
  categories: readonly Category[];
  /** The sheet script has no categories yet. */
  outdated: boolean;
}

interface Options {
  data(): CalendarData;
  /** A category has been renamed, or deleted (`to` is ''). Called before `onChanged`. */
  onRenamed(from: string, to: string): void;
  onChanged(change?: Change): void;
  /** The user has finished with the view. */
  onDone(): void;
  /** Something new has appeared under the finger. */
  onShown(): void;
}

export interface CategoryEditor {
  show(store: EventStore): void;
  /** The store has listed something new. */
  update(): void;
  /** Escape: a step back. */
  back(): void;
  /** Drops the store and everything typed. */
  reset(): void;
}

type State = 'list' | 'editing' | 'confirm-delete' | 'confirm-discard' | 'busy';

export function createCategoryEditor(
  view: HTMLFormElement,
  { data, onRenamed, onChanged, onDone, onShown }: Options,
): CategoryEditor {
  const find = <E extends HTMLElement = HTMLElement>(selector: string) => view.querySelector<E>(selector)!;
  const heading = find('#category-heading');
  const list = find<HTMLUListElement>('#category-list');
  const empty = find('#category-empty');
  const add = find<HTMLButtonElement>('#category-add');
  const fields = find<HTMLFieldSetElement>('#category-fields');
  const name = find<HTMLInputElement>('#category-name');
  const error = find('#error-category');
  const colours = find('#category-colours');
  const message = find('#category-message');
  const save = find<HTMLButtonElement>('#category-save');
  const remove = find<HTMLButtonElement>('#category-delete');
  const question = find('#category-question');

  colours.replaceChildren(...COLOURS.map((c) => swatch('category-colour', c.name, c.name, c.name)));

  let store: EventStore | undefined;
  let state: State = 'list';
  /** The category being edited, as last seen; absent while adding. */
  let seen: Category | undefined;
  /** What the fields showed when opened. */
  let initial = '';
  /** Sent and not answered: it may be in the list already. */
  let tried: Category | undefined;
  /** Counts what `reset` has thrown away, so that a late answer is not acted on. */
  let session = 0;
  let shown = '';

  const chosen = () => colours.querySelector<HTMLInputElement>(':checked')!.value as Colour;
  const isDirty = () => JSON.stringify([name.value, chosen()]) !== initial;

  function say(text: string): void {
    message.textContent = text;
    message.hidden = !text;
  }

  function showError(text: string): void {
    error.textContent = text;
    error.hidden = !text;
    name.setAttribute('aria-invalid', `${!!text}`);
    if (text) name.setAttribute('aria-describedby', error.id);
    else name.removeAttribute('aria-describedby');
  }

  function setState(next: State): void {
    state = next;
    const listing = next === 'list';
    heading.textContent = listing ? 'Edit categories' : seen ? 'Edit category' : 'New category';
    list.hidden = add.hidden = !listing;
    empty.hidden = !listing || data().categories.length > 0;
    fields.hidden = listing;
    // Nothing can be typed, and Enter cannot save, while a question is open.
    fields.disabled = next !== 'editing';
    for (const row of view.querySelectorAll<HTMLElement>('[data-actions]')) {
      row.hidden = row.dataset.actions !== (next === 'busy' ? 'editing' : next);
    }
    for (const button of view.querySelectorAll<HTMLButtonElement>('.footer button')) button.disabled = next === 'busy';
    view.setAttribute('aria-busy', `${next === 'busy'}`);
    remove.hidden = !seen;
    if (next !== 'busy') {
      save.textContent = 'Save';
      remove.textContent = 'Delete';
    }
  }

  function renderList(): void {
    const { categories, outdated } = data();
    add.disabled = outdated;
    empty.hidden = state !== 'list' || categories.length > 0;
    // Rebuilt only when it differs, so that a refresh does not take the focus.
    const text = JSON.stringify([categories, outdated]);
    if (text === shown) return;
    shown = text;
    const focused = (document.activeElement as HTMLElement | null)?.closest('li')?.dataset.name;
    const inList = list.contains(document.activeElement);
    const colourOf = new Map(readCategories(categories).list.map((c) => [categoryKey(c.name), c.colour]));
    list.replaceChildren(
      ...categories.map((category) => {
        const item = document.createElement('li');
        item.dataset.name = category.name;
        const label = document.createElement('span');
        label.className = 'category-name';
        label.textContent = category.name;
        label.style.setProperty('--colour', `var(${property(colourOf.get(categoryKey(category.name))!)})`);
        const colour = document.createElement('small');
        colour.textContent = colourOf.get(categoryKey(category.name))!;
        label.append(colour);
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.textContent = 'Edit';
        edit.setAttribute('aria-label', `Edit ${category.name}`);
        edit.disabled = outdated;
        edit.addEventListener('click', () => open(category, colourOf.get(categoryKey(category.name))!));
        item.append(label, edit);
        return item;
      }),
    );
    if (inList) focusItem(focused);
  }

  function focusItem(named: string | undefined): void {
    const item = [...list.children].find((li) => categoryKey((li as HTMLElement).dataset.name) === categoryKey(named));
    (item?.querySelector('button') ?? (add.disabled ? find('#category-done') : add)).focus();
  }

  function showList(focus?: string, text = ''): void {
    seen = tried = undefined;
    setState('list');
    say(text);
    renderList();
    onShown();
    focusItem(focus);
  }

  /** Opens the fields for a category, or for a new one. */
  function open(category: Category | undefined, colour: Colour): void {
    seen = category;
    name.value = category?.name ?? '';
    colours.querySelector<HTMLInputElement>(`input[value="${colour}"]`)!.checked = true;
    initial = JSON.stringify([name.value, colour]);
    showError('');
    say('');
    setState('editing');
    onShown();
    name.focus();
  }

  function back(): void {
    if (state === 'busy') return;
    if (state === 'list') return onDone();
    if (state !== 'editing') {
      setState('editing');
      name.focus();
    } else if (isDirty()) {
      setState('confirm-discard');
      onShown();
      find('[data-actions="confirm-discard"] [data-back]').focus();
    } else showList(seen?.name);
  }

  function ask(): void {
    const count = countIn(data().rows, seen!.name);
    const events = count === 1 ? '1 event is in it and will have' : `${count} events are in it and will have`;
    question.textContent = `Delete “${seen!.name}”? ${count ? `${events} no category.` : 'No events are in it.'}`;
  }

  function failureText(failure: CategoryFailure, action: 'save' | 'delete'): string {
    switch (failure.reason) {
      case 'conflict':
        return `This category was changed elsewhere. ${
          action === 'save' ? 'Save again to replace that version with yours.' : 'Delete again to delete it anyway.'
        }`;
      case 'not_found':
        return 'That category had been renamed or deleted elsewhere.';
      case 'name_taken':
        return 'There is already a category with this name.';
      case 'too_many':
        return 'There can be no more categories.';
      default:
        return `Could not ${action}. ${refusalText(failure)}`;
    }
  }

  /** Shows the busy state while the store works, then the outcome. */
  async function change(
    action: 'save' | 'delete',
    run: (store: EventStore) => Promise<CategoryResult>,
    /** The name afterwards. */
    to: string,
  ): Promise<void> {
    const button = action === 'save' ? save : remove;
    const from = session;
    const category = seen;
    say('');
    setState('busy');
    button.textContent = action === 'save' ? 'Saving…' : 'Deleting…';
    let result: CategoryResult;
    try {
      result = await run(store!);
    } catch (thrown) {
      console.error(thrown);
      result = { ok: false, reason: 'temporary' };
    }
    if (from !== session) return;
    setState('editing');
    if (result.ok) {
      const { categories } = result;
      // Not while another row still has the old name: its events stay with that one.
      const gone = category && !categories.some((c) => categoryKey(c.name) === categoryKey(category.name));
      const renamed = category && (gone || categoryKey(category.name) === categoryKey(to));
      if (renamed) onRenamed(category.name, to);
      // Applied first, so that the list shows it and can put the focus on it.
      onChanged({ categories, ...(renamed ? { renamed: { from: category.name, to } } : {}) });
      showList(action === 'save' ? to : undefined);
      return;
    }
    const text = failureText(result, action);
    if (result.reason === 'not_found') {
      showList(undefined, text);
    } else {
      if (result.reason === 'conflict') seen = result.current;
      if (result.reason === 'name_taken') showError(text);
      else say(text);
      (result.reason === 'name_taken' ? name : button).focus();
    }
    if (result.reason !== 'temporary') onChanged();
  }

  view.addEventListener('submit', (event) => {
    event.preventDefault();
    if (state !== 'editing') return;
    const next = { name: name.value.trim(), color: chosen() };
    const same = (c: Category, other?: Category) => c.name === other?.name && c.color === other?.color;
    const others = data().categories.filter((c) => c.name !== seen?.name && !same(c, tried) && !(!seen && same(c, next)));
    // A longer name typed into the sheet may be kept while its colour is changed.
    const wrong = next.name === seen?.name ? undefined : checkCategory(next.name, others);
    showError(wrong ?? '');
    if (wrong) return name.focus();
    const previous = seen;
    tried = next;
    void change('save', (store) => (previous ? store.editCategory(previous, next) : store.addCategory(next)), next.name);
  });

  name.addEventListener('input', () => showError(''));
  add.addEventListener('click', () => open(undefined, nextColour(data().categories)));
  remove.addEventListener('click', () => {
    ask();
    setState('confirm-delete');
    onShown();
    find('[data-actions="confirm-delete"] [data-back]').focus();
  });
  find('#category-confirm-delete').addEventListener('click', () => {
    const category = seen;
    if (state === 'confirm-delete' && category) void change('delete', (store) => store.deleteCategory(category), '');
  });
  for (const button of view.querySelectorAll('[data-back]')) {
    button.addEventListener('click', () => {
      setState('editing');
      name.focus();
    });
  }
  find('#category-cancel').addEventListener('click', back);
  find('#category-discard').addEventListener('click', () => showList(seen?.name));
  find('#category-done').addEventListener('click', onDone);

  return {
    show(next) {
      store = next;
      view.hidden = false;
      shown = '';
      showList(data().categories[0]?.name, data().outdated ? refusalText({ reason: 'outdated_script' }) : '');
    },
    update() {
      if (view.hidden) return;
      renderList();
      if (state === 'confirm-delete') ask();
    },
    back,
    reset() {
      session++;
      store = seen = tried = undefined;
      state = 'list';
      initial = shown = '';
      list.replaceChildren();
      question.textContent = '';
      say('');
      view.reset();
      view.hidden = true;
    },
  };
}
