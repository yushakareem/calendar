// The sheet store against the real script, joined by a fake fetch. Invented values only.
import type { EventRow } from '../src/core/events';
import { createSheetStore } from '../src/sheet-store';
import { HEADER, KEY, load } from './sheet-fakes';

export const CONNECTION = { url: 'https://script.google.com/macros/s/invented-test-deployment/exec', key: KEY };

/** A cell as the script itself stores it: plain text. */
const stored = (value: string) => ({ value, display: value, format: '@', formula: '' });

/** What happens to one request. */
export type Fault =
  /** It never arrives. */
  | 'offline'
  /** The script does it, and the reply never comes back. */
  | 'reply-lost'
  /** It is never answered at all. */
  | 'silence'
  /** The script answers at once, and the answer arrives when `until` resolves. */
  | { until: Promise<unknown> }
  /** The script does not run; this is the answer instead. */
  | { body: string; status?: number };

export function openSheet(rows: readonly EventRow[] = [], options: { key?: string; timeoutMs?: number } = {}) {
  const app = load({
    rows: rows.map((row) => HEADER.map((name) => stored((row as Record<string, string>)[name] ?? ''))),
  });
  const faults: Fault[] = [];
  const requests: { url: string; init: RequestInit }[] = [];

  async function request(url: string, init: RequestInit): Promise<Response> {
    requests.push({ url, init });
    const fault = faults.shift();
    if (fault === 'offline') throw new TypeError('Failed to fetch');
    if (fault === 'silence') {
      return new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason)));
    }
    if (typeof fault === 'object' && 'body' in fault) return new Response(fault.body, { status: fault.status ?? 200 });
    const reply = app.raw(String(init.body)).text;
    if (fault === 'reply-lost') throw new TypeError('Failed to fetch');
    if (fault) await fault.until;
    return new Response(reply);
  }

  const connection = { ...CONNECTION, key: options.key ?? KEY };
  return {
    app,
    requests,
    request,
    /** Applies to the next request not yet spoken for. */
    next: (...more: Fault[]) => void faults.push(...more),
    store: createSheetStore(connection, { request, timeoutMs: options.timeoutMs }),
  };
}
