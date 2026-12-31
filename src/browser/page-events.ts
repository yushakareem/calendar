/** When this page is seen, and when it is used. */
import type { Page } from '../live-rows';

/** Hidden or shown, including shown again from the back-forward cache. */
export const browserPage: Page = {
  visible: () => document.visibilityState === 'visible',
  watch(listener) {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) listener();
    };
    document.addEventListener('visibilitychange', listener);
    window.addEventListener('pageshow', restored);
    return () => {
      document.removeEventListener('visibilitychange', listener);
      window.removeEventListener('pageshow', restored);
    };
  },
};

/**
 * Asks `refuse` before anything acts on the user's next move. If it returns true,
 * the move goes no further: a key must not press what has just appeared.
 */
export function beforeUse(refuse: () => boolean): void {
  const check = (event: Event) => {
    if (!refuse()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  for (const type of ['pointerdown', 'keydown', 'wheel']) {
    window.addEventListener(type, check, { capture: true, passive: false });
  }
  browserPage.watch(() => void refuse());
}
