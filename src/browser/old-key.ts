/**
 * Cleanup after "Remember me", which earlier versions offered: they kept a key in
 * the IndexedDB database "calendar", which every site at this address can read.
 * The whole database is deleted at each start. Nothing waits for the answer: while
 * an old tab has it open the deletion waits too, and if this page is closed first
 * the next start asks again.
 */
export function deleteOldKey(storage: () => { deleteDatabase(name: string): unknown } | undefined): void {
  try {
    storage()?.deleteDatabase('calendar');
  } catch {
    // Storage is unavailable, so there is no key to be read either.
  }
}
