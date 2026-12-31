/** Tells this browser's other tabs that the calendar has been locked. Carries nothing else. */

const NAME = 'calendar-lock';

/** `onLock` is called when another tab locks. Returns how to tell the others. */
export function createLockSignal(onLock: () => void): () => void {
  try {
    const channel = new BroadcastChannel(NAME);
    channel.addEventListener('message', onLock);
    return () => channel.postMessage(NAME);
  } catch {
    // Without BroadcastChannel, a change to local storage reaches the other tabs.
    window.addEventListener('storage', (event) => {
      if (event.key === NAME && event.newValue) onLock();
    });
    return () => {
      try {
        localStorage.setItem(NAME, `${Date.now()}`);
      } catch {
        // Storage is blocked too: the other tabs are not told.
      }
    };
  }
}
