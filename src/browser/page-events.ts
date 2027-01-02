/** When this page is seen. */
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
