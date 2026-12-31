/** Where event rows are kept: in memory for guests, in the sheet for the family (#11). */
import type { EventRow } from './events';

/**
 * Rows, not events, so that rows nobody can understand are still listed and
 * reported, and so that a change can say which row the user last saw.
 *
 * Still to come (#7), with the same shapes in every store:
 *   add(values)       resolves to the new row, with its id
 *   edit(seen, values) and delete(seen)
 *                     `seen` is the row as listed; the sheet store refuses if
 *                     the row has changed since, and resolves with the current one
 */
export interface EventStore {
  /** Every row, each with an id. The rows are the caller's own copies. */
  list(): Promise<EventRow[]>;
}

/** Holds the rows in this tab only; a reload forgets every change. */
export function createGuestStore(initial: readonly EventRow[]): EventStore {
  const taken = new Set(initial.map((row) => row.id));
  let next = 0;
  const newId = (): string => {
    let id: string;
    do id = `guest-${++next}`;
    while (taken.has(id));
    return id;
  };
  const rows = initial.map((row) => ({ ...row, id: row.id || newId() }));
  return { list: async () => rows.map((row) => ({ ...row })) };
}
