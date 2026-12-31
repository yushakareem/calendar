/**
 * The control at the top: `‹ 2027 ›` in the year view, and in a month or a day
 * the way back up, `‹ 2027` or `‹ March 2027`. It only reports what is asked
 * for; `show` says what is on screen.
 */
import type { YearRange } from '../core/config';
import type { Place } from '../core/levels';
import { MONTH_NAMES } from '../core/scene';

export function createYearControl(range: YearRange, onYear: (year: number) => void, onBack: () => void) {
  const element = document.querySelector<HTMLElement>('#year-control')!;
  const label = element.querySelector<HTMLElement>('#year-label')!;
  const previous = element.querySelector<HTMLButtonElement>('#year-previous')!;
  const next = element.querySelector<HTMLButtonElement>('#year-next')!;
  const back = element.querySelector<HTMLButtonElement>('#back')!;
  const backLabel = element.querySelector<HTMLElement>('#back-label')!;
  let shown = range.firstYear;

  // Marked as disabled rather than disabled, which would drop the keyboard's focus.
  const stopped = (button: HTMLButtonElement) => button.getAttribute('aria-disabled') === 'true';
  previous.addEventListener('click', () => stopped(previous) || onYear(shown - 1));
  next.addEventListener('click', () => stopped(next) || onYear(shown + 1));
  back.addEventListener('click', onBack);

  /** Changes between the year's three parts and the one button back. */
  function showBack(on: boolean): void {
    if (back.hidden !== on) return;
    const focused = element.contains(document.activeElement);
    back.hidden = !on;
    previous.hidden = label.hidden = next.hidden = on;
    // What had the keyboard's focus has gone: its place goes to what is there now.
    if (focused) (on ? back : previous).focus();
    element.classList.remove('changed');
    void element.offsetWidth;
    element.classList.add('changed');
  }

  return {
    element,
    show({ level, year, month }: Place): void {
      shown = year;
      // Only a change is written, so that a screen reader announces each year once.
      if (label.textContent !== `${year}`) label.textContent = `${year}`;
      previous.setAttribute('aria-disabled', `${year <= range.firstYear}`);
      next.setAttribute('aria-disabled', `${year >= range.lastYear}`);
      if (level !== 'year') {
        const to = level === 'day' ? `${MONTH_NAMES[month - 1]} ${year}` : `${year}`;
        if (backLabel.textContent !== to) {
          backLabel.textContent = to;
          back.setAttribute('aria-label', `Back to ${to}`);
        }
      }
      showBack(level !== 'year');
    },
  };
}
