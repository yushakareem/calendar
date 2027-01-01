/**
 * The event store for the family's sheet: requests to the sheet script, whose
 * contract is in the header of apps-script/Code.gs.
 *
 * The connection is secret. It goes into requests and nowhere else: nothing here
 * logs, and no error carries any of it.
 */
import { type Category, categoryKey } from './core/categories';
import { COLUMNS, type EventRow } from './core/events';
import {
  type CategoryFailure,
  type CategoryResult,
  type DeleteResult,
  type EventStore,
  ListError,
  type Refusal,
  type SaveResult,
  type StoreFailure,
  keepsCategory,
  sameValues,
} from './core/store';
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

const OUTDATED = { ok: false, reason: 'outdated_script' } as const;

function categoryFrom(value: unknown): Category | undefined {
  const { name, color } = (value ?? {}) as Record<string, unknown>;
  return typeof name === 'string' && typeof color === 'string' ? { name, color } : undefined;
}

/** The categories in a reply; nothing if they are not all there. */
function categoriesFrom(value: unknown): Category[] | undefined {
  const list = Array.isArray(value) ? value.map(categoryFrom) : undefined;
  return list?.every((category) => category !== undefined) ? (list as Category[]) : undefined;
}

/** The refusals that any request may meet. */
function refusalFrom(reply: Reply): { ok: false } & Refusal {
  switch (reply.error) {
    case 'unauthorized':
    case 'invalid_request':
      return { ok: false, reason: reply.error };
    case 'missing_columns':
      return { ok: false, reason: 'missing_columns', columns: Array.isArray(reply.columns) ? reply.columns.map(String) : [] };
    default:
      return TEMPORARY;
  }
}

function categoryFailureFrom(reply: Reply): CategoryFailure {
  switch (reply.error) {
    case 'not_found':
    case 'name_taken':
    case 'too_many':
      return { ok: false, reason: reply.error };
    case 'conflict': {
      const current = categoryFrom(reply.category);
      return current ? { ok: false, reason: 'conflict', current } : TEMPORARY;
    }
    default:
      return refusalFrom(reply);
  }
}

function failureFrom(reply: Reply): StoreFailure {
  switch (reply.error) {
    case 'not_found':
    case 'unknown_category':
      return { ok: false, reason: reply.error };
    case 'conflict': {
      const current = rowFrom(reply.event);
      return current ? { ok: false, reason: 'conflict', current } : TEMPORARY;
    }
    default:
      return refusalFrom(reply);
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
  /** Whether the script is from before categories, as the last list showed. */
  let outdated: boolean | undefined;

  /** The values of a row, as the script writes them: trimmed, and '' for nothing. */
  const standard = (row: EventRow) => Object.fromEntries(COLUMNS.map((c) => [c, (row[c] ?? '').trim()]));

  /**
   * Sends an edit or delete. `lost` says that this very change was sent before
   * and got no reply, so finding it already made is this user's own doing.
   * Anything else that differs is someone else's work, and is left to the user.
   */
  async function change(body: object, sent: string) {
    const lost = unanswered.has(sent);
    const reply = await send(body);
    if (!reply) unanswered.add(sent);
    // A refusal for now says nothing about the earlier try.
    else if (reply.ok || (reply.error !== 'busy' && reply.error !== 'server_error')) unanswered.delete(sent);
    return { reply, lost };
  }

  /** An event's edit or delete, known again by its values however they are spaced. */
  const changeRow = (body: { op: string; previous: EventRow; event?: EventRow }) =>
    change(body, JSON.stringify([body.op, standard(body.previous), body.event && standard(body.event)]));

  /** Lists the store, noting whether its script knows categories. */
  async function listReply() {
    const reply = await send({ op: 'list' });
    if (reply?.ok && Array.isArray(reply.events)) outdated = reply.categories === undefined;
    return reply;
  }

  /**
   * An older script refuses what it does not understand as an invalid request.
   * If nothing has been listed yet, ask, so as to say which it is.
   */
  async function explain<F extends { reason: string }>(failure: F): Promise<F | typeof OUTDATED> {
    if (failure.reason !== 'invalid_request') return failure;
    if (outdated === undefined) await listReply();
    return outdated ? OUTDATED : failure;
  }

  async function changeCategory(
    body: { op: string; previous?: Category; category?: Category },
    /** Whether a lost try evidently arrived, judging by the categories held now. */
    arrived: (failure: CategoryFailure, now: Category[]) => boolean = () => false,
  ): Promise<CategoryResult> {
    if (outdated) return OUTDATED;
    const { reply, lost } = await change(body, JSON.stringify(body));
    if (!reply) return TEMPORARY;
    const categories = categoriesFrom(reply.categories);
    if (reply.ok) return categories ? { ok: true, categories } : TEMPORARY;
    const failure = categoryFailureFrom(reply);
    if (lost && categories && arrived(failure, categories)) return { ok: true, categories };
    return explain(failure);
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
      const reply = await listReply();
      const rows = reply?.ok && Array.isArray(reply.events) ? reply.events.map(rowFrom) : undefined;
      // A script from before categories sends none.
      const categories = reply?.ok && reply.categories === undefined ? [] : categoriesFrom(reply?.categories);
      if (rows?.every((row) => row !== undefined) && categories) {
        return { rows: rows as EventRow[], categories, ...(outdated ? { outdated } : {}) };
      }
      const { ok: _, ...refusal } = reply && !reply.ok ? refusalFrom(reply) : TEMPORARY;
      throw new ListError(refusal);
    },

    async add(values, id) {
      // It would take the event and lose the category, or refuse it.
      if (outdated) return OUTDATED;
      const reply = await send({ op: 'add', event: { ...values, ...(id ? { id } : {}) } });
      if (!reply) return TEMPORARY;
      const result = saved(reply);
      return result.ok ? result : explain(result);
    },

    async edit(seen, values) {
      // It would empty the colour of every event saved: the calendar no longer sends one.
      if (outdated) return OUTDATED;
      const { reply, lost } = await changeRow({ op: 'edit', previous: seen, event: values });
      if (!reply) return TEMPORARY;
      const result = saved(reply);
      if (result.ok) return result;
      if (lost && result.reason === 'conflict' && result.current.id === seen.id) {
        const { current } = result;
        const sent = keepsCategory(values, seen) ? { ...values, category: current.category } : values;
        if (sameValues(current, sent)) return { ok: true, row: current };
      }
      return explain(result);
    },

    async delete(seen): Promise<DeleteResult> {
      if (outdated) return OUTDATED;
      const { reply, lost } = await changeRow({ op: 'delete', previous: seen });
      if (!reply) return TEMPORARY;
      if (reply.ok) return { ok: true };
      const failure = failureFrom(reply);
      return lost && failure.reason === 'not_found' ? { ok: true } : explain(failure);
    },

    addCategory: (category) => changeCategory({ op: 'add_category', category }),

    editCategory: (seen, next) =>
      changeCategory({ op: 'edit_category', previous: seen, category: next }, (failure, now) => {
        const there = (c: Category) => c.name === next.name && categoryKey(c.color) === categoryKey(next.color);
        // Recoloured, it is a conflict with itself; renamed, the old name is gone.
        if (failure.reason === 'conflict') return there(failure.current);
        return failure.reason === 'not_found' && now.some(there);
      }),

    deleteCategory: (seen) =>
      changeCategory({ op: 'delete_category', previous: seen }, (failure) => failure.reason === 'not_found'),

    dispose() {
      held = undefined;
      for (const controller of running) controller.abort();
    },
  };
}
