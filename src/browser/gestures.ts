/**
 * Turns mouse, touch, trackpad and wheel input on an element into drags, pinches,
 * zooms and taps. Points are in the element's CSS pixels.
 */
import { type GestureHandlers, createRecogniser, wheelFactor } from '../core/gesture';
import type { Point } from '../core/view';

export type { GestureHandlers };

export interface Handlers extends GestureHandlers {
  /** A pointer has gone down: anything moving should stop under it. */
  onHold(): void;
  onWheelZoom(anchor: Point, factor: number): void;
}

/** Safari's own trackpad pinch event, which the DOM types leave out. */
interface GestureEvent extends UIEvent {
  scale: number;
  clientX: number;
  clientY: number;
}

export function listenForGestures(element: HTMLElement, handlers: Handlers): void {
  const recogniser = createRecogniser(handlers, (run, delay) => {
    const timer = window.setTimeout(run, delay);
    return () => window.clearTimeout(timer);
  });
  const pointOf = ({ clientX, clientY }: { clientX: number; clientY: number }): Point => {
    const box = element.getBoundingClientRect();
    return { x: clientX - box.left, y: clientY - box.top };
  };

  element.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    // A first finger means that any still held here were lost without notice.
    if (event.isPrimary && recogniser.active) recogniser.reset();
    element.setPointerCapture(event.pointerId);
    handlers.onHold();
    recogniser.down(event.pointerId, pointOf(event), event.pointerType);
  });
  element.addEventListener('pointermove', (event) => {
    // The mouse button was let go somewhere that did not tell us.
    if (event.pointerType === 'mouse' && !(event.buttons & 1)) recogniser.cancel(event.pointerId);
    else recogniser.move(event.pointerId, pointOf(event));
  });
  element.addEventListener('pointerup', (event) => recogniser.up(event.pointerId));
  // After an ordinary release the pointer is already forgotten, so these do nothing.
  element.addEventListener('pointercancel', (event) => recogniser.cancel(event.pointerId));
  element.addEventListener('lostpointercapture', (event) => recogniser.cancel(event.pointerId));
  window.addEventListener('blur', () => recogniser.reset());
  element.addEventListener('contextmenu', (event) => event.preventDefault());
  // A tap acts as the finger lifts. Without this the browser's own click would
  // follow, and land on whatever the tap has just opened.
  element.addEventListener('touchend', (event) => event.preventDefault(), { passive: false });

  // The entrance, a form, dialog or message over the calendar keeps its own scrolling.
  const inForm = ({ target }: Event) => target instanceof Element && !!target.closest('#entrance, dialog, form, #row-errors');

  // The window, not the element: over a button the page must not zoom either.
  window.addEventListener(
    'wheel',
    (event) => {
      // Ctrl is a pinch, which would zoom the page even over a form.
      if (inForm(event) && !event.ctrlKey) return;
      event.preventDefault();
      if (inForm(event)) return;
      recogniser.forgetTap();
      handlers.onWheelZoom(pointOf(event), wheelFactor(event, element.clientHeight));
    },
    { passive: false },
  );

  // Safari reports a trackpad pinch as gesture events. iOS sends them for fingers
  // too, which the pointer events above already handle.
  let scale = 1;
  const onGesture = (event: Event) => {
    event.preventDefault();
    const gesture = event as GestureEvent;
    if (event.type === 'gesturechange' && !recogniser.active && gesture.scale > 0) {
      const at = pointOf(gesture);
      recogniser.forgetTap();
      handlers.onPinch(at, at, gesture.scale / scale);
    }
    scale = gesture.scale || 1;
  };
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(type, onGesture, { passive: false });
  }

  // Older iOS scrolls and bounces the page despite the styles.
  document.addEventListener('touchmove', (event) => void (inForm(event) || event.preventDefault()), { passive: false });
}
