/** Where event rows are kept: in memory for guests, in the sheet for the family (#11). */
import { COLUMNS, type EventRow } from './events';

/** An event's values, without the id. A column left out is empty. */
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
  | { reason: 'invalid_request' };

/** Why a change was not made. */
export type StoreFailure = { ok: false } & (
  | Refusal
  /** The row is not as last seen; `current` is what it is now. */
  | { reason: 'conflict'; current: EventRow }
  | { reason: 'not_found' }
);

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
 */
export interface EventStore {
  /** Every row, each with an id. The rows are the caller's own copies. Rejects with a ListError. */
  list(): Promise<EventRow[]>;
  /**
   * `id` is 8 to 64 of A-Z a-z 0-9 _ -. Give one, and repeat it when retrying,
   * so that the event cannot be added twice.
   */
  add(values: EventValues, id?: string): Promise<SaveResult>;
  /** Replaces the values of the row `seen`, as it was listed. */
  edit(seen: EventRow, values: EventValues): Promise<SaveResult>;
  delete(seen: EventRow): Promise<DeleteResult>;
}

/** Whether two rows say the same, an empty cell being the same as a missing one. */
const sameRow = (a: EventRow, b: EventRow) => COLUMNS.every((column) => (a[column] ?? '') === (b[column] ?? ''));

/** Whether two rows say the same, ids and surrounding spaces aside. */
export const sameValues = (a: EventRow, b: EventRow) =>
  COLUMNS.every((column) => column === 'id' || (a[column] ?? '').trim() === (b[column] ?? '').trim());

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

/** Holds the rows in this tab only; a reload forgets every change. */
export function createGuestStore(initial: readonly EventRow[]): EventStore {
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

  /** The place of the row the user saw, or why it cannot be changed. */
  function find(seen: EventRow): number | StoreFailure {
    const index = rows.findIndex((row) => row.id === seen.id);
    if (index < 0) return { ok: false, reason: 'not_found' };
    if (!sameRow(rows[index], seen)) return { ok: false, reason: 'conflict', current: { ...rows[index] } };
    return index;
  }

  return {
    list: async () => rows.map((row) => ({ ...row })),
    async add(values, id) {
      const held = id ? rows.find((row) => row.id === id) : undefined;
      if (held) return { ok: true, row: { ...held }, duplicate: true };
      const row = { ...values, id: id || newId() };
      taken.add(row.id);
      rows.push(row);
      return { ok: true, row: { ...row } };
    },
    async edit(seen, values) {
      const found = find(seen);
      if (typeof found !== 'number') return found;
      rows[found] = { ...values, id: rows[found].id };
      return { ok: true, row: { ...rows[found] } };
    },
    async delete(seen) {
      const found = find(seen);
      if (typeof found !== 'number') return found;
      rows.splice(found, 1);
      return { ok: true };
    },
  };
}
