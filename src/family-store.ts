/** Where the unlocked connection goes: the family's events. */
import type { EventStore } from './core/store';
import type { Connection } from './lock/connection-lock';

/**
 * The event store for the family's sheet. #11 builds it; until then there is
 * none, and the calendar says so instead of showing or accepting any events.
 */
export function openFamilyStore(_connection: Connection): EventStore | undefined {
  return undefined;
}
