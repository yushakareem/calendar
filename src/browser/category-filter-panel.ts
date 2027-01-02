/**
 * The eye button at the top right and the panel it opens, with a switch for each
 * category. The panel is a modal dialog: a tap outside it reaches nothing else,
 * and it cannot be open together with the event form. Names only ever reach the
 * page as text content.
 */
import { NO_CATEGORY, type Category, categoryKey, readCategories } from '../core/categories';
import type { CategoryFilter } from '../core/category-filter';
import { property } from './swatch';

export interface FilterPanel {
  /** The categories or the hidden ones may have changed. */
  show(categories: readonly Category[]): void;
  close(): void;
  readonly button: HTMLButtonElement;
  readonly isOpen: boolean;
  /** When it last closed, on the clock of performance.now(). */
  readonly closedAt: number;
}

const LABEL = 'Show or hide categories';

/** `onChange` is called when the user has hidden or shown something. */
export function createFilterPanel(filter: CategoryFilter, onChange: () => void): FilterPanel {
  const button = document.querySelector<HTMLButtonElement>('#filter')!;
  const count = button.querySelector<HTMLElement>('#filter-count')!;
  const panel = document.querySelector<HTMLDialogElement>('#filter-panel')!;
  const list = panel.querySelector<HTMLUListElement>('#filter-list')!;
  const all = panel.querySelector<HTMLButtonElement>('#filter-all')!;
  const done = panel.querySelector<HTMLButtonElement>('#filter-done')!;
  let categories: readonly Category[] = [];
  let closedAt = -Infinity;

  function rowFor(key: string): HTMLLIElement {
    const item = document.createElement('li');
    item.dataset.key = key;
    const label = document.createElement('label');
    const name = document.createElement('span');
    name.className = 'category-name';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('role', 'switch');
    input.addEventListener('change', () => {
      filter.setHidden(key, !input.checked);
      onChange();
    });
    label.append(name, input);
    item.append(label);
    return item;
  }

  /**
   * Brings the rows up to date in place, so that a refresh takes neither the
   * focus nor the scroll position from the user.
   */
  function renderList(): void {
    const wanted = [
      { name: NO_CATEGORY, key: '', colour: 'grey' as const },
      ...readCategories(categories).list.map((c) => ({ name: c.name, key: categoryKey(c.name), colour: c.colour })),
    ];
    const focused = document.activeElement;
    const at = [...list.children].findIndex((item) => item.contains(focused));
    const items = new Map([...list.querySelectorAll('li')].map((item) => [item.dataset.key!, item]));
    const next = wanted.map(({ name, key, colour }) => {
      const item = items.get(key) ?? rowFor(key);
      items.delete(key);
      const label = item.querySelector<HTMLElement>('.category-name')!;
      if (label.textContent !== name) label.textContent = name;
      label.style.setProperty('--colour', `var(${property(colour)})`);
      item.querySelector('input')!.checked = !filter.isHidden(key);
      return item;
    });
    for (const gone of items.values()) gone.remove();
    next.forEach((item, index) => {
      if (list.children[index] !== item) list.insertBefore(item, list.children[index] ?? null);
    });
    // Moving or removing the row that had the focus loses it.
    if (at >= 0 && document.activeElement !== focused) {
      const to = (focused as HTMLElement).isConnected
        ? (focused as HTMLElement)
        : next[Math.min(at, next.length - 1)].querySelector('input')!;
      to.focus({ preventScroll: true });
    }
    // Marked rather than disabled, which would drop the keyboard's focus.
    all.setAttribute('aria-disabled', `${filter.count === 0}`);
  }

  function render(): void {
    const hidden = filter.count;
    button.classList.toggle('hiding', hidden > 0);
    button.setAttribute('aria-label', hidden ? `${LABEL}, ${hidden} hidden` : LABEL);
    count.textContent = hidden ? `${hidden}` : '';
    count.hidden = !hidden;
    if (panel.open) renderList();
  }

  function close(): void {
    if (panel.open) panel.close();
  }

  button.addEventListener('click', () => {
    panel.showModal();
    button.setAttribute('aria-expanded', 'true');
    renderList();
    list.scrollTop = 0;
    list.querySelector('input')!.focus({ preventScroll: true });
  });
  all.addEventListener('click', () => {
    if (filter.count === 0) return;
    filter.showAll();
    onChange();
  });
  done.addEventListener('click', close);

  // Outside the panel is the dialog itself. A press that began inside and was let go outside is not a tap there.
  let pressedOutside = false;
  panel.addEventListener('pointerdown', ({ target }) => (pressedOutside = target === panel));
  panel.addEventListener('click', ({ target }) => {
    if (target === panel && pressedOutside) close();
  });
  // Taken at the key, so that the calendar does not also go back a level.
  panel.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    close();
  });
  panel.addEventListener('close', () => {
    closedAt = performance.now();
    button.setAttribute('aria-expanded', 'false');
    // Safari does not focus a button that is tapped, so the browser cannot be left to return it.
    if (!button.hidden) button.focus();
  });

  return {
    show(next) {
      categories = next;
      render();
    },
    close,
    button,
    get isOpen() {
      return panel.open;
    },
    get closedAt() {
      return closedAt;
    },
  };
}
