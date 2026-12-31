/** Where the unlocked connection goes: the family's events. */
import type { Connection } from './lock/connection-lock';
import { type SheetStore, createSheetStore } from './sheet-store';

/** The event store for the family's sheet. */
export function openFamilyStore(connection: Connection): SheetStore {
  return createSheetStore(connection);
}
