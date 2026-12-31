/** The window as the calendar sees it: its size, less what the keyboard takes, and the room kept at its edges. */
import { isKeyboard } from '../core/window';
import type { Insets, Viewport } from '../core/view';

/** Room for the year control at the top and for the buttons at the bottom, beyond the safe areas. */
const CONTROL_ROOM = 56;
const BUTTON_ROOM = 60;
/** The keyboard may take this long to leave after its field has, in milliseconds. */
const KEYBOARD_LEAVES = 1000;

const TYPED_IN = 'textarea, select, input:not([type="radio"], [type="checkbox"])';

/** `onSettled` is called once a keyboard should be gone, to look at the window again. */
export function watchWindow(onSettled: () => void) {
  let leftAt = -Infinity;
  document.addEventListener('focusout', ({ target }) => {
    if (!(target instanceof Element) || !target.matches(TYPED_IN)) return;
    leftAt = performance.now();
    window.setTimeout(onSettled, KEYBOARD_LEAVES + 100);
  });
  const typing = () => !!document.activeElement?.matches(TYPED_IN) || performance.now() - leftAt < KEYBOARD_LEAVES;

  // env() can only be read through a style that uses it.
  const probe = document.querySelector<HTMLElement>('#safe-area')!;
  const reserved = (): Insets => {
    const style = getComputedStyle(probe);
    return {
      top: parseFloat(style.paddingTop) + CONTROL_ROOM,
      right: parseFloat(style.paddingRight),
      bottom: parseFloat(style.paddingBottom) + BUTTON_ROOM,
      left: parseFloat(style.paddingLeft),
    };
  };

  return {
    /** The window to lay the calendar out in, `shown` being the one it is laid out in now. */
    next(size: { width: number; height: number }, shown?: Viewport): Viewport {
      if (shown && isKeyboard(shown, size, typing())) return shown;
      return { width: size.width, height: size.height, insets: reserved() };
    },
  };
}
