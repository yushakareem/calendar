/** Which changes of the window's size count. No DOM. */
import type { Viewport } from './view';

/**
 * On Android and some iPads the on-screen keyboard takes height from the window.
 * That must not turn or resize the calendar behind the form.
 */
export function isKeyboard(shown: Viewport, next: Viewport, typing: boolean): boolean {
  return typing && next.width === shown.width && next.height < shown.height;
}
