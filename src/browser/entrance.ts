/** The first screen: who is using the calendar, and the family's password. */
import type { Connection } from '../lock/connection-lock';
import type { FamilyAccess, UnlockResult } from '../lock/family-access';

export interface Entrance {
  show(): void;
  hide(): void;
}

interface Options {
  access: FamilyAccess;
  onGuest(): void;
  onFamily(connection: Connection): void;
}

const PROBLEMS: Record<Exclude<UnlockResult['status'], 'unlocked'>, string> = {
  'wrong-password': 'Wrong password. Check it and try again.',
  'not-set-up': 'Yusha Family is not set up yet. Choose Guest to try the calendar.',
  unreachable: 'Could not load Yusha Family. Check the connection and press the button again.',
  damaged: 'The family connection file cannot be used. It has to be made again. Guest still works.',
};
const INSECURE = 'Yusha Family needs a secure connection. Open this page with https (or on localhost).';
const FAILED = 'Something went wrong. Reload the page and try again.';

/**
 * How long the password stays in the hidden form after unlocking, for a password
 * manager to finish reading it before offering to save.
 */
const CLEAR_AFTER_MS = 1000;

/** Web Crypto exists only on HTTPS and localhost. */
const secure = () => !!globalThis.crypto?.subtle;

export function createEntrance({ access, onGuest, onFamily }: Options): Entrance {
  const screen = document.querySelector<HTMLElement>('#entrance')!;
  const find = <E extends HTMLElement = HTMLElement>(selector: string) => screen.querySelector<E>(selector)!;
  const guest = find<HTMLButtonElement>('#enter-guest');
  const family = find<HTMLButtonElement>('#enter-family');
  const familyStep = find('#family-step');
  const message = find('#family-message');
  const form = find<HTMLFormElement>('#unlock-form');
  const password = find<HTMLInputElement>('#family-password');
  const showPassword = find<HTMLInputElement>('#show-password');
  const unlock = find<HTMLButtonElement>('#unlock');
  const error = find('#unlock-error');

  /** Counts visits to the entrance, so that a late answer is not acted on. */
  let visit = 0;
  let busy = false;
  /** Set between unlocking and clearing the form. */
  let clearing: ReturnType<typeof setTimeout> | undefined;

  function say(text: string): void {
    message.textContent = text;
    message.hidden = !text;
  }

  function complain(text: string): void {
    error.textContent = text;
    error.hidden = !text;
    password.setAttribute('aria-invalid', `${!!text}`);
  }

  function setBusy(next: boolean): void {
    busy = next;
    form.setAttribute('aria-busy', `${next}`);
    // Read-only rather than disabled, which password managers take for absent.
    password.readOnly = next;
    showPassword.disabled = unlock.disabled = next;
    unlock.textContent = next ? 'Unlocking…' : 'Unlock';
  }

  /** As "Show password" asks. */
  function showAsAsked(): void {
    password.type = showPassword.checked ? 'text' : 'password';
  }

  /** Password managers only file what is in a password field. */
  function conceal(): void {
    password.type = 'password';
  }

  /** Leaves nothing typed behind. */
  function reset(): void {
    clearTimeout(clearing);
    clearing = undefined;
    form.reset();
    password.type = 'password';
    complain('');
    setBusy(false);
    form.hidden = true;
    familyStep.hidden = true;
    family.setAttribute('aria-expanded', 'false');
    say('');
  }

  async function openFamilyStep(): Promise<void> {
    familyStep.hidden = false;
    family.setAttribute('aria-expanded', 'true');
    if (!form.hidden) return password.focus();
    if (!secure()) return say(INSECURE);
    const from = visit;
    say('Checking…');
    const { status } = await access.check().catch(() => ({ status: 'damaged' as const }));
    if (from !== visit) return;
    say(status === 'ready' ? '' : PROBLEMS[status]);
    form.hidden = status !== 'ready';
    if (status === 'ready') password.focus();
  }

  async function submit(): Promise<void> {
    if (busy) return;
    complain('');
    conceal();
    // Read only now: a password manager may fill the field without any typing.
    if (!password.value) {
      showAsAsked();
      complain('Enter the password.');
      return password.focus();
    }
    const from = visit;
    setBusy(true);
    let result: UnlockResult | undefined;
    try {
      result = await access.unlock(password.value);
    } catch (failure) {
      console.error(failure);
    }
    if (from !== visit) return;
    // Still busy, so that the hidden form cannot be submitted again.
    if (result?.status === 'unlocked') return succeed(result.connection);
    setBusy(false);
    showAsAsked();
    complain(result ? PROBLEMS[result.status] : FAILED);
    password.focus();
    password.select();
  }

  /**
   * A password manager takes it that the password was right when the form goes
   * away, with a change of history for good measure. So it is hidden at once and
   * cleared a moment later.
   */
  function succeed(connection: Connection): void {
    clearing = setTimeout(reset, CLEAR_AFTER_MS);
    history.replaceState(history.state, '');
    onFamily(connection);
  }

  guest.addEventListener('click', onGuest);
  family.addEventListener('click', () => void openFamilyStep());
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void submit();
  });
  password.addEventListener('input', () => complain(''));
  showPassword.addEventListener('change', showAsAsked);
  // Before the submit event, which a click or Enter both reach through this click.
  unlock.addEventListener('click', conceal);

  return {
    show() {
      visit++;
      reset();
      screen.hidden = false;
      guest.focus();
    },
    hide() {
      visit++;
      // After an unlock the form is left as it is until its timer clears it.
      if (clearing === undefined) reset();
      screen.hidden = true;
    },
  };
}
