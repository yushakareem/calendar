/** Where event rows are kept: in memory for guests, in the sheet for the family (#11). */
import { COLUMNS, type EventRow } from './events';

/** An event's values, without the id. A column left out is empty. */
export type EventValues = Omit<EventRow, 'id'>;

/**
 * Why a change was not made. The names are those of the sheet script's errors;
 * its "busy" and "server_error", and a request that got no reply, are "temporary".
 */
export type StoreFailure =
  /** The row is not as last seen; `current` is what it is now. */
  | { ok: false; reason: 'conflict'; current: EventRow }
  | { ok: false; reason: 'not_found' }
  /** The same request may succeed later. */
  | { ok: false; reason: 'temporary' };

/** `duplicate` marks an add whose id was already there; `row` is then what is held. */
export type SaveResult = { ok: true; row: EventRow; duplicate?: boolean } | StoreFailure;
export type DeleteResult = { ok: true } | StoreFailure;

/**
 * Rows, not events, so that rows nobody can understand are still listed and
 * reported, and so that a change can say which row the user last saw. A change
 * that cannot be made resolves with the reason; it does not reject.
 */
export interface EventStore {
  /** Every row, each with an id. The rows are the caller's own copies. */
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

const sameRow = (a: EventRow, b: EventRow) => COLUMNS.every((column) => (a[column] ?? '') === (b[column] ?? ''));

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
