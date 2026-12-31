/** The first screen: who is using the calendar. */

export interface Entrance {
  show(): void;
  hide(): void;
}

export function createEntrance({ onGuest }: { onGuest(): void }): Entrance {
  const screen = document.querySelector<HTMLElement>('#entrance')!;
  const guest = screen.querySelector<HTMLButtonElement>('#enter-guest')!;
  const family = screen.querySelector<HTMLButtonElement>('#enter-family')!;
  // #9 puts the password step in here.
  const familyStep = screen.querySelector<HTMLElement>('#family-step')!;

  function showFamilyStep(shown: boolean): void {
    familyStep.hidden = !shown;
    family.setAttribute('aria-expanded', `${shown}`);
  }

  guest.addEventListener('click', onGuest);
  family.addEventListener('click', () => showFamilyStep(true));

  return {
    show() {
      showFamilyStep(false);
      screen.hidden = false;
      guest.focus();
    },
    hide() {
      screen.hidden = true;
    },
  };
}
