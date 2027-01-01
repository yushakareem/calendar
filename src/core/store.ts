/** Where event rows are kept: in memory for guests, in the sheet for the family (#11). */
import { type Category, MAX_CATEGORIES, categoryKey } from './categories';
import { COLUMNS, type EventRow } from './events';

/**
 * An event's values, without the id. A column left out is empty, except that an
 * edit without a category keeps the one the row has.
 */
export type EventValues = Omit<EventRow, 'id'>;

/**
 * Why the store could not be used at all. The names are those of the sheet
 * script's errors; its "busy" and "server_error", and a request that got no
 * usable reply, are "temporary".
 */
export type Refusal =
  /** The same request may succeed later. */
  | { reason: 'temporary' }
  /** The key is not the sheet's. */
  | { reason: 'unauthorized' }
  /** Row 1 of the sheet lacks these headers. */
  | { reason: 'missing_columns'; columns: readonly string[] }
  /** The script does not understand the request. */
  | { reason: 'invalid_request' }
  /** The script is older than the calendar: rows can be listed, nothing changed. */
  | { reason: 'outdated_script' };

/** Why a change was not made. */
export type StoreFailure = { ok: false } & (
  | Refusal
  /** The row is not as last seen; `current` is what it is now. */
  | { reason: 'conflict'; current: EventRow }
  | { reason: 'not_found' }
  /** The category chosen is not in the list. */
  | { reason: 'unknown_category' }
);

/** Why a category was not changed. */
export type CategoryFailure = { ok: false } & (
  | Refusal
  /** The category is not as last seen; `current` is what it is now. */
  | { reason: 'conflict'; current: Category }
  | { reason: 'not_found' }
  | { reason: 'name_taken' }
  | { reason: 'too_many' }
);

export type CategoryResult = { ok: true; categories: Category[] } | CategoryFailure;

export interface Listing {
  /** Every row, each with an id. The rows are the caller's own copies. */
  rows: EventRow[];
  categories: Category[];
  /** The sheet script is older than the calendar, and has no categories. */
  outdated?: boolean;
}

/** What `list` rejects with. */
export class ListError extends Error {
  override name = 'ListError';
  constructor(readonly refusal: Refusal) {
    super(`Could not list the events: ${refusal.reason}.`);
  }
}

/** `duplicate` marks an add whose id was already there; `row` is then what is held. */
export type SaveResult = { ok: true; row: EventRow; duplicate?: boolean } | StoreFailure;
export type DeleteResult = { ok: true } | StoreFailure;

/**
 * Rows, not events, so that rows nobody can understand are still listed and
 * reported, and so that a change can say which row the user last saw. A change
 * that cannot be made resolves with the reason; it does not reject.
 *
 * A row names its category, ignoring capitals and surrounding spaces. Giving an
 * edit the category that was seen chooses nothing: the row keeps what it has now,
 * so that a rename or another person's choice is not undone.
 */
export interface EventStore {
  /** The rows and the categories together. Rejects with a ListError. */
  list(): Promise<Listing>;
  /**
   * `id` is 8 to 64 of A-Z a-z 0-9 _ -. Give one, and repeat it when retrying,
   * so that the event cannot be added twice.
   */
  add(values: EventValues, id?: string): Promise<SaveResult>;
  /** Replaces the values of the row `seen`, as it was listed. */
  edit(seen: EventRow, values: EventValues): Promise<SaveResult>;
  delete(seen: EventRow): Promise<DeleteResult>;
  /** Adding the very same category again does nothing. */
  addCategory(category: Category): Promise<CategoryResult>;
  /** Renames or recolours the category `seen`; its events go with it. */
  editCategory(seen: Category, next: Category): Promise<CategoryResult>;
  /** Its events are left without a category. */
  deleteCategory(seen: Category): Promise<CategoryResult>;
}

/** Whether an edit chooses no new category, so that the row keeps the one it has. */
export const keepsCategory = (values: EventValues, seen: EventRow) =>
  values.category === undefined || categoryKey(values.category) === categoryKey(seen.category);

const sameCell = (column: (typeof COLUMNS)[number], a: EventRow, b: EventRow) =>
  column === 'category'
    ? categoryKey(a[column]) === categoryKey(b[column])
    : (a[column] ?? '').trim() === (b[column] ?? '').trim();

/** Whether two rows say the same, ids and surrounding spaces aside. */
export const sameValues = (a: EventRow, b: EventRow) => COLUMNS.every((column) => column === 'id' || sameCell(column, a, b));

/**
 * Adds an event under `id`, or finishes an earlier try whose reply was lost.
 * `earlier` is what those tries sent. A row under this id that says something
 * else again has been changed by someone, and is not overwritten.
 */
export async function addOnce(
  store: EventStore,
  id: string,
  values: EventValues,
  earlier: readonly EventValues[],
): Promise<SaveResult> {
  const result = await store.add(values, id);
  if (!result.ok || !result.duplicate || sameValues(result.row, values)) return result;
  if (earlier.some((tried) => sameValues(result.row, tried))) return store.edit(result.row, values);
  return { ok: false, reason: 'conflict', current: result.row };
}

const sameColour = (a: Category, b: Category) => categoryKey(a.color) === categoryKey(b.color);

/** Holds the rows and categories in this tab only; a reload forgets every change. */
export function createGuestStore(initial: readonly EventRow[], initialCategories: readonly Category[] = []): EventStore {
  const taken = new Set(initial.map((row) => row.id));
  let next = 0;
  const newId = (): string => {
    let id: string;
    do id = `guest-${++next}`;
    while (taken.has(id));
    taken.add(id);
    return id;
  };
  const rows: EventRow[] = initial.map((row) => ({ ...row, id: row.id || newId() }));
  let categories: Category[] = initialCategories.map((category) => ({ ...category }));

  const named = (name: string | undefined) => categories.filter((c) => categoryKey(c.name) === categoryKey(name));
  const listed = () => categories.map((category) => ({ ...category }));
  const done = (): CategoryResult => ({ ok: true, categories: listed() });

  /**
   * The place of the row the user saw, or why it cannot be changed. `wanted` is
   * the category being given to it, or undefined if it keeps its own.
   */
  function find(seen: EventRow, wanted: string | undefined): number | StoreFailure {
    const index = rows.findIndex((row) => row.id === seen.id);
    if (index < 0) return { ok: false, reason: 'not_found' };
    const row = rows[index];
    const differs = COLUMNS.some((column) => column !== 'category' && (row[column] ?? '') !== (seen[column] ?? ''));
    const now = categoryKey(row.category);
    // Someone else's choice counts; a rename or deletion of the one seen does not.
    const recategorised =
      wanted !== undefined &&
      now !== categoryKey(seen.category) &&
      now !== categoryKey(wanted) &&
      (!seen.category || named(seen.category).length > 0);
    return differs || recategorised ? { ok: false, reason: 'conflict', current: { ...row } } : index;
  }

  /** The category seen, if it is still so, and whether another has its name. */
  function findCategory(seen: Category): { category: Category; shared: boolean } | CategoryFailure {
    const candidates = named(seen.name);
    if (!candidates.length) return { ok: false, reason: 'not_found' };
    const category = candidates.find((c) => c.name === seen.name && sameColour(c, seen));
    if (!category) return { ok: false, reason: 'conflict', current: { ...candidates[0] } };
    return { category, shared: candidates.length > 1 };
  }

  function recategorise(from: string, to: string): void {
    rows.forEach((row, i) => {
      if (categoryKey(row.category) === categoryKey(from)) rows[i] = { ...row, category: to };
    });
  }

  return {
    list: async () => ({ rows: rows.map((row) => ({ ...row })), categories: listed() }),
    async add(values, id) {
      const held = id ? rows.find((row) => row.id === id) : undefined;
      if (held) return { ok: true, row: { ...held }, duplicate: true };
      const category = values.category?.trim() ? named(values.category)[0] : undefined;
      if (values.category?.trim() && !category) return { ok: false, reason: 'unknown_category' };
      const row = { ...values, ...(category ? { category: category.name } : {}), id: id || newId() };
      taken.add(row.id);
      rows.push(row);
      return { ok: true, row: { ...row } };
    },
    async edit(seen, values) {
      const keeps = keepsCategory(values, seen);
      const found = find(seen, keeps ? undefined : values.category);
      if (typeof found !== 'number') return found;
      let category = rows[found].category;
      if (!keeps) {
        category = values.category!.trim() ? named(values.category)[0]?.name : '';
        if (category === undefined) return { ok: false, reason: 'unknown_category' };
      }
      rows[found] = { ...values, ...(category === undefined ? {} : { category }), id: rows[found].id };
      return { ok: true, row: { ...rows[found] } };
    },
    async delete(seen) {
      const found = find(seen, '');
      if (typeof found !== 'number') return found;
      rows.splice(found, 1);
      return { ok: true };
    },
    async addCategory(category) {
      const added = { name: category.name.trim(), color: category.color };
      const [held] = named(added.name);
      if (held) return held.name === added.name && sameColour(held, added) ? done() : { ok: false, reason: 'name_taken' };
      if (categories.length >= MAX_CATEGORIES) return { ok: false, reason: 'too_many' };
      categories.push(added);
      return done();
    },
    async editCategory(seen, values) {
      const found = findCategory(seen);
      if ('ok' in found) return found;
      const { category, shared } = found;
      const name = values.name.trim();
      if (categoryKey(name) !== categoryKey(category.name) && named(name).length) return { ok: false, reason: 'name_taken' };
      if (!shared && name !== category.name) recategorise(category.name, name);
      categories[categories.indexOf(category)] = { name, color: values.color };
      return done();
    },
    async deleteCategory(seen) {
      const found = findCategory(seen);
      if ('ok' in found) return found;
      if (!found.shared) recategorise(found.category.name, '');
      categories = categories.filter((category) => category !== found.category);
      return done();
    },
  };
}
