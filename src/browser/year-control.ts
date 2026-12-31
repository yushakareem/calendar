/**
 * The control at the top, `‹ 2027 ›`: which year is shown, and the way to the
 * others. It only reports what is asked for; `show` says what is on screen.
 */
import type { YearRange } from '../core/config';

export function createYearControl(range: YearRange, onYear: (year: number) => void) {
  const element = document.querySelector<HTMLElement>('#year-control')!;
  const label = element.querySelector<HTMLElement>('#year-label')!;
  const previous = element.querySelector<HTMLButtonElement>('#year-previous')!;
  const next = element.querySelector<HTMLButtonElement>('#year-next')!;
  let shown = range.firstYear;

  // Marked as disabled rather than disabled, which would drop the keyboard's focus.
  const stopped = (button: HTMLButtonElement) => button.getAttribute('aria-disabled') === 'true';
  previous.addEventListener('click', () => stopped(previous) || onYear(shown - 1));
  next.addEventListener('click', () => stopped(next) || onYear(shown + 1));

  return {
    element,
    show(year: number): void {
      shown = year;
      // Only a change is written, so that a screen reader announces each year once.
      if (label.textContent !== `${year}`) label.textContent = `${year}`;
      previous.setAttribute('aria-disabled', `${year <= range.firstYear}`);
      next.setAttribute('aria-disabled', `${year >= range.lastYear}`);
    },
  };
}
