// Loads apps-script/Code.gs into a sandbox with small stand-ins for the Apps Script services.
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

export const KEY = 'test-key-not-a-real-one';
export const HEADER = ['id', 'start_date', 'end_date', 'start_time', 'duration', 'title', 'color'];
/** A zone away from UTC, so that reading a date in the wrong zone shows up. */
const TIME_ZONE = 'Asia/Kolkata';
const OFFSET = '+05:30';

interface Cell {
  value: unknown;
  display: string;
  format: string;
  formula: string;
}
type Input = string | number | boolean | Cell;

const cell = (value: unknown, display: string, format = '', formula = ''): Cell => ({ value, display, format, formula });
const empty = (): Cell => cell('', '');

/** Turns what is written to a cell into what Sheets would store. */
function entered(input: unknown, format: string): Cell {
  if (typeof input !== 'string') return cell(input, String(input), format);
  if (input.startsWith("'")) return cell(input.slice(1), input.slice(1), format);
  // Range.setValue interprets a leading "=" as a formula, whatever the cell's format.
  if (input.startsWith('=')) {
    const result = /^=[\d+*\/ -]+$/.test(input) ? runInContext(input.slice(1), createContext()) : '#NAME?';
    return cell(result, String(result), format, input);
  }
  if (format === '@') return cell(input, input, format);
  const date = /^(\d{4})-(\d\d)-(\d\d)$/.exec(input);
  if (date) return dateCell(input, `${date[3]}/${date[2]}/${date[1]}`);
  if (/^\d{1,2}:\d\d$/.test(input)) return timeCell(input);
  if (/^-?\d+(\.\d+)?$/.test(input)) return cell(Number(input), input);
  return cell(input, input);
}

/** A date-formatted cell: a Date at midnight (or `time`) in the spreadsheet's zone. */
export const dateCell = (iso: string, display: string, time = '00:00') =>
  cell(new Date(`${iso}T${time}:00${OFFSET}`), display, 'date');

/** A time-formatted cell. Sheets counts times from 30 December 1899. */
export const timeCell = (display: string) => cell(new Date('1899-12-30T00:00:00Z'), display, 'time');

export interface Options {
  rows?: Input[][];
  key?: string | null;
  tabs?: Record<string, Input[][]>;
  maxRows?: number;
}

export function load(options: Options = {}) {
  const lock = { held: false, unavailable: false, taken: 0 };
  const log: string[] = [];
  const writes: { locked: boolean; flushed: boolean }[] = [];
  let uuid = 0;
  let failure: Error | null = null;
  /** Run while a request waits for the lock: what another request did meanwhile. */
  let whileWaiting: (() => void) | null = null;

  const changed = () => writes.push({ locked: lock.held, flushed: false });

  function makeSheet(name: string, input: Input[][]) {
    const grid: Cell[][] = input.map((row) =>
      row.map((v) => (typeof v === 'object' ? v : v === '' ? empty() : entered(v, ''))),
    );
    let maxRows = options.maxRows ?? 1000;
    const at = (r: number, c: number) => grid[r]?.[c] ?? empty();
    const lastRow = () => grid.reduce((last, row, i) => (row.some((x) => x.value !== '') ? i + 1 : last), 0);
    const lastColumn = () => Math.max(1, ...grid.map((row) => row.length));
    const range = (row: number, column: number, rows = 1, columns = 1) => {
      if (row < 1 || column < 1 || row + rows - 1 > maxRows) throw new Error('Range is outside the sheet');
      const read = <T>(pick: (c: Cell) => T) =>
        Array.from({ length: rows }, (_, r) =>
          Array.from({ length: columns }, (_, c) => pick(at(row - 1 + r, column - 1 + c))),
        );
      const write = (change: (old: Cell) => Cell) => {
        for (let r = row - 1; r < row - 1 + rows; r++) {
          while (grid.length <= r) grid.push([]);
          for (let c = column - 1; c < column - 1 + columns; c++) {
            while (grid[r].length <= c) grid[r].push(empty());
            grid[r][c] = change(grid[r][c]);
          }
        }
        changed();
      };
      const self = {
        getValues: () => {
          if (failure) throw failure;
          return read((x) => x.value);
        },
        getDisplayValues: () => read((x) => x.display),
        setNumberFormat: (format: string) => (write((old) => ({ ...old, format })), self),
        setValue: (value: unknown) => (write((old) => entered(value, old.format)), self),
      };
      return self;
    };
    return {
      grid,
      getName: () => name,
      getDataRange: () => range(1, 1, Math.max(1, lastRow()), lastColumn()),
      getRange: range,
      getLastRow: lastRow,
      getMaxRows: () => maxRows,
      insertRowAfter: (after: number) => {
        grid.splice(after, 0, []);
        maxRows++;
        changed();
      },
      deleteRow: (position: number) => {
        // As with a frozen header: the only other row cannot be deleted.
        if (maxRows <= 2) throw new Error('It is not possible to delete all non-frozen rows.');
        maxRows--;
        grid.splice(position - 1, 1);
        changed();
      },
    };
  }

  const tabs = Object.entries(options.tabs ?? { Events: [HEADER, ...(options.rows ?? [])] }).map(
    ([name, rows]) => makeSheet(name, rows),
  );
  const key = options.key === undefined ? KEY : options.key;
  const logger = (...args: unknown[]) => void log.push(args.map(String).join(' '));

  const context = createContext({
    console: { log: logger, info: logger, warn: logger, error: logger },
    Logger: { log: logger },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getSheetByName: (name: string) => tabs.find((t) => t.getName() === name) ?? null,
        getSheets: () => tabs,
        getSpreadsheetTimeZone: () => TIME_ZONE,
      }),
      flush: () => writes.forEach((w) => (w.flushed = w.flushed || lock.held)),
    },
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: (name: string) => (name === 'CALENDAR_KEY' ? key : null) }),
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => {
          if (lock.unavailable || lock.held) return false;
          whileWaiting?.();
          whileWaiting = null;
          lock.taken++;
          return (lock.held = true);
        },
        releaseLock: () => {
          if (writes.some((w) => w.locked && !w.flushed)) throw new Error('released before flush');
          lock.held = false;
        },
      }),
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (text: string) => {
        const output = { text, mimeType: 'text/plain', setMimeType: (m: string) => ((output.mimeType = m), output) };
        return output;
      },
    },
    Utilities: {
      getUuid: () => `generated-${++uuid}`,
      formatDate: (date: Date, timeZone: string, pattern: string) => {
        const parts = Object.fromEntries(
          new Intl.DateTimeFormat('en-GB', {
            timeZone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
          })
            .formatToParts(date)
            .map((p) => [p.type, p.value]),
        );
        const tokens: Record<string, string> = { yyyy: parts.year, MM: parts.month, dd: parts.day, HH: parts.hour, mm: parts.minute };
        return pattern.replace(/yyyy|MM|dd|HH|mm/g, (t) => tokens[t]);
      },
    },
  });

  runInContext(readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8'), context);
  const script = context as unknown as {
    doGet(e: unknown): { text: string; mimeType: string };
    doPost(e: unknown): { text: string; mimeType: string };
  };

  const raw = (contents: string) => script.doPost({ postData: { contents, type: 'text/plain' } });
  const sheet = tabs.find((t) => t.getName() === 'Events') ?? tabs[0];

  return {
    lock,
    log,
    writes,
    sheet,
    tabs,
    raw,
    get: () => JSON.parse(script.doGet({ parameter: { key: KEY } }).text),
    send: (body: object) => JSON.parse(raw(JSON.stringify({ key: KEY, ...body })).text),
    /** The data rows as the sheet shows them. */
    shown: () => sheet.grid.slice(1).map((row) => row.map((c) => c.display)),
    cells: () => sheet.grid,
    failWith: (error: Error) => (failure = error),
    whileWaiting: (action: () => void) => (whileWaiting = action),
  };
}
