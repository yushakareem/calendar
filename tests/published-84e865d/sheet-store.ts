/**
 * The event store for the family's sheet: requests to the sheet script, whose
 * contract is in the header of apps-script/Code.gs.
 *
 * The connection is secret. It goes into requests and nowhere else: nothing here
 * logs, and no error carries any of it.
 */
import { COLUMNS, type EventRow } from './core/events';
import { type DeleteResult, type EventStore, ListError, type Refusal, type SaveResult, type StoreFailure, sameValues } from './core/store';
import type { Connection } from './lock/connection-lock';

export interface SheetStore extends EventStore {
  /** Gives up requests in progress and drops the connection. Nothing is sent afterwards. */
  dispose(): void;
}

interface Options {
  request?: (url: string, init: RequestInit) => Promise<Response>;
  timeoutMs?: number;
}

/** Apps Script can take several seconds, and a write first waits up to ten for another. */
export const TIMEOUT_MS = 30_000;

/** A reply from the script. Nothing else counts as one: not an error page, nor silence. */
type Reply = { ok: true; [name: string]: unknown } | { ok: false; error: string; [name: string]: unknown };

const TEMPORARY = { ok: false, reason: 'temporary' } as const;

/** The known columns of a row in a reply, as text; nothing if it is not a row. */
function rowFrom(value: unknown): EventRow | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const given = value as Record<string, unknown>;
  return Object.fromEntries(COLUMNS.map((c) => [c, typeof given[c] === 'string' ? given[c] : '']));
}

function failureFrom(reply: Reply): StoreFailure {
  switch (reply.error) {
    case 'unauthorized':
    case 'invalid_request':
      return { ok: false, reason: reply.error };
    case 'missing_columns':
      return { ok: false, reason: 'missing_columns', columns: Array.isArray(reply.columns) ? reply.columns.map(String) : [] };
    case 'not_found':
      return { ok: false, reason: 'not_found' };
    case 'conflict': {
      const current = rowFrom(reply.event);
      return current ? { ok: false, reason: 'conflict', current } : TEMPORARY;
    }
    default:
      return TEMPORARY;
  }
}

export function createSheetStore(
  connection: Connection,
  { request = (url, init) => fetch(url, init), timeoutMs = TIMEOUT_MS }: Options = {},
): SheetStore {
  let held: Connection | undefined = { ...connection };
  const running = new Set<AbortController>();
  /** Changes sent and never answered: each may or may not have been made. */
  const unanswered = new Set<string>();

  /** The values of a row, as the script writes them: trimmed, and '' for nothing. */
  const standard = (row: EventRow) => Object.fromEntries(COLUMNS.map((c) => [c, (row[c] ?? '').trim()]));

  /**
   * Sends an edit or delete. `lost` says that this very change was sent before
   * and got no reply, so finding it already made is this user's own doing.
   * Anything else that differs is someone else's work, and is left to the user.
   */
  async function change(body: { op: string; previous: EventRow; event?: EventRow }) {
    const sent = JSON.stringify([body.op, standard(body.previous), body.event && standard(body.event)]);
    const lost = unanswered.has(sent);
    const reply = await send(body);
    if (!reply) unanswered.add(sent);
    // A refusal for now says nothing about the earlier try.
    else if (reply.ok || failureFrom(reply).reason !== 'temporary') unanswered.delete(sent);
    return { reply, lost };
  }

  /** The script's reply, or nothing if none came. */
  async function send(body: object): Promise<Reply | undefined> {
    if (!held) return undefined;
    const controller = new AbortController();
    running.add(controller);
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      // A text body and no headers of our own: no preflight, which a script cannot answer.
      const response = await request(held.url, {
        method: 'POST',
        body: JSON.stringify({ key: held.key, ...body }),
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        redirect: 'follow',
        signal: controller.signal,
      });
      if (!response.ok) return undefined;
      const reply: unknown = JSON.parse(await response.text());
      return typeof (reply as Reply | null)?.ok === 'boolean' && held ? (reply as Reply) : undefined;
    } catch {
      // Offline, timed out, or a page instead of JSON. The error may quote the address.
      return undefined;
    } finally {
      clearTimeout(timer);
      running.delete(controller);
    }
  }

  const saved = (reply: Reply): SaveResult => {
    if (!reply.ok) return failureFrom(reply);
    const row = rowFrom(reply.event);
    if (!row) return TEMPORARY;
    return reply.duplicate === true ? { ok: true, row, duplicate: true } : { ok: true, row };
  };

  return {
    async list() {
      const reply = await send({ op: 'list' });
      const events = reply?.ok && Array.isArray(reply.events) ? reply.events.map(rowFrom) : undefined;
      if (events?.every((row) => row !== undefined)) return events as EventRow[];
      const { ok: _, ...failure } = reply && !reply.ok ? failureFrom(reply) : TEMPORARY;
      // Neither a conflict nor a missing row can come of listing.
      const refusal: Refusal = failure.reason === 'conflict' || failure.reason === 'not_found' ? { reason: 'temporary' } : failure;
      throw new ListError(refusal);
    },

    async add(values, id) {
      const reply = await send({ op: 'add', event: { ...values, ...(id ? { id } : {}) } });
      return reply ? saved(reply) : TEMPORARY;
    },

    async edit(seen, values) {
      const { reply, lost } = await change({ op: 'edit', previous: seen, event: values });
      if (!reply) return TEMPORARY;
      const result = saved(reply);
      if (lost && !result.ok && result.reason === 'conflict' && result.current.id === seen.id && sameValues(result.current, values)) {
        return { ok: true, row: result.current };
      }
      return result;
    },

    async delete(seen): Promise<DeleteResult> {
      const { reply, lost } = await change({ op: 'delete', previous: seen });
      if (!reply) return TEMPORARY;
      if (reply.ok) return { ok: true };
      const failure = failureFrom(reply);
      return lost && failure.reason === 'not_found' ? { ok: true } : failure;
    },

    dispose() {
      held = undefined;
      for (const controller of running) controller.abort();
    },
  };
}
