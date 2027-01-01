// The sheet store against the real script, joined by a fake fetch. Invented values only.
import type { Category } from '../src/core/categories';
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

export function openSheet(
  rows: readonly EventRow[] = [],
  options: { key?: string; timeoutMs?: number; categories?: readonly Category[]; script?: URL } = {},
) {
  const table = (header: string[], list: readonly object[]) =>
    [header, ...list.map((row) => header.map((name) => (row as Record<string, string>)[name] ?? ''))].map((r) =>
      r.map(stored),
    );
  // The script as it was before categories has neither the column nor the tab.
  const old = !!options.script;
  const app = load({
    script: options.script,
    tabs: {
      Events: table(old ? HEADER.slice(0, 7) : HEADER, rows),
      ...(old ? {} : { Categories: table(['name', 'color'], options.categories ?? []) }),
    },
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
