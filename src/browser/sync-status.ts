/** A small note on loading and refreshing the family's events. Nothing while all is well. */
import { refusalText } from '../core/refusal-text';
import type { SyncState } from '../live-rows';

const clock = (time: number) =>
  new Date(time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

function textOf(state: SyncState): string {
  if (state.status === 'loading') return 'Loading events…';
  if (state.status === 'ready') return state.outdated ? refusalText({ reason: 'outdated_script' }) : '';
  if (state.since === undefined) return `Could not load the events. ${refusalText(state.refusal)}`;
  const why = state.refusal.reason === 'temporary' ? '' : `\n${refusalText(state.refusal)}`;
  return `Could not refresh. Last updated ${clock(state.since)}.${why}`;
}

export function createSyncStatus(onRetry: () => void) {
  const box = document.querySelector<HTMLElement>('#sync')!;
  const text = document.querySelector<HTMLElement>('#sync-text')!;
  const retry = document.querySelector<HTMLButtonElement>('#sync-retry')!;
  retry.addEventListener('click', onRetry);

  /** Nothing to hide it. */
  return (state?: SyncState): void => {
    const message = state ? textOf(state) : '';
    text.textContent = message;
    box.hidden = !message;
    retry.hidden = !(state?.status === 'failed' && state.since === undefined);
  };
}
