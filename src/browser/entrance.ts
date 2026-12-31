/** The first screen: who is using the calendar, and the family's password. */
import type { Connection } from '../lock/connection-lock';
import type { FamilyAccess, UnlockResult } from '../lock/family-access';

export interface Entrance {
  /** `warning` is shown until the next visit. */
  show(warning?: string): void;
  hide(): void;
  /** Lets a remembered device straight in, unless the user has gone elsewhere first. */
  resume(): Promise<void>;
  /** Calls off a `resume` that has not yet let anyone in. */
  stopResume(): void;
}

interface Options {
  access: FamilyAccess;
  onGuest(): void;
  onFamily(connection: Connection, notRemembered: boolean): void;
}

const PROBLEMS: Record<Exclude<UnlockResult['status'], 'unlocked'>, string> = {
  'wrong-password': 'Wrong password. Check it and try again.',
  'not-set-up': 'Yusha Family is not set up yet. Choose Guest to try the calendar.',
  unreachable: 'Could not load Yusha Family. Check the connection and press the button again.',
  damaged: 'The family connection file cannot be used. It has to be made again. Guest still works.',
};
const INSECURE = 'Yusha Family needs a secure connection. Open this page with https (or on localhost).';
const FAILED = 'Something went wrong. Reload the page and try again.';

/** Web Crypto exists only on HTTPS and localhost. */
const secure = () => !!globalThis.crypto?.subtle;

export function createEntrance({ access, onGuest, onFamily }: Options): Entrance {
  const screen = document.querySelector<HTMLElement>('#entrance')!;
  const find = <E extends HTMLElement = HTMLElement>(selector: string) => screen.querySelector<E>(selector)!;
  const guest = find<HTMLButtonElement>('#enter-guest');
  const family = find<HTMLButtonElement>('#enter-family');
  const familyStep = find('#family-step');
  const message = find('#family-message');
  const warningNote = find('#entrance-warning');
  const form = find<HTMLFormElement>('#unlock-form');
  const password = find<HTMLInputElement>('#family-password');
  const showPassword = find<HTMLInputElement>('#show-password');
  const rememberMe = find<HTMLInputElement>('#remember-me');
  const unlock = find<HTMLButtonElement>('#unlock');
  const error = find('#unlock-error');

  /** Counts visits to the entrance, so that a late answer is not acted on. */
  let visit = 0;
  let busy = false;
  let stopped = 0;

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
    showPassword.disabled = rememberMe.disabled = unlock.disabled = next;
    unlock.textContent = next ? 'Unlocking…' : 'Unlock';
  }

  /** Leaves nothing typed behind. */
  function reset(): void {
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
    if (!password.value) {
      complain('Enter the password.');
      return password.focus();
    }
    const from = visit;
    setBusy(true);
    let result: UnlockResult | undefined;
    try {
      result = await access.unlock(password.value, rememberMe.checked);
    } catch (failure) {
      console.error(failure);
    }
    if (from !== visit) return;
    setBusy(false);
    if (result?.status === 'unlocked') return onFamily(result.connection, !!result.notRemembered);
    complain(result ? PROBLEMS[result.status] : FAILED);
    password.focus();
    password.select();
  }

  guest.addEventListener('click', onGuest);
  family.addEventListener('click', () => void openFamilyStep());
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void submit();
  });
  password.addEventListener('input', () => complain(''));
  showPassword.addEventListener('change', () => (password.type = showPassword.checked ? 'text' : 'password'));

  return {
    show(warning = '') {
      visit++;
      reset();
      warningNote.textContent = warning;
      warningNote.hidden = !warning;
      screen.hidden = false;
      guest.focus();
    },
    hide() {
      visit++;
      reset();
      screen.hidden = true;
    },
    async resume() {
      if (!secure()) return;
      const from = visit;
      const before = stopped;
      const connection = await access.resume();
      if (connection && from === visit && before === stopped) onFamily(connection, false);
    },
    stopResume() {
      stopped++;
    },
  };
}
