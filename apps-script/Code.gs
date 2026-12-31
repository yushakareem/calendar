/**
 * Sheet script for the calendar: lists, adds, edits and deletes the events in this sheet.
 *
 * INSTALL (once)
 *  1. The tab holding the events is named "Events" (without one, the first tab is used).
 *     Row 1 names the columns, in any order:
 *       id  start_date  end_date  start_time  duration  title  color
 *     Other columns are allowed and left alone.
 *  2. In the sheet: Extensions > Apps Script. Replace the contents of Code.gs with this file.
 *  3. Project Settings > Script Properties: add CALENDAR_KEY, a long random value.
 *     Never write it in this file. Without it every request is refused.
 *  4. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone.
 *     Approve the permission request and keep the web app URL private.
 *     After changing this file: Deploy > Manage deployments > edit > New version.
 *
 * REQUEST
 *  POST a JSON body with Content-Type text/plain, so that a browser sends no preflight:
 *    fetch(url, { method: 'POST', body: JSON.stringify(request) })
 *
 *    { key, op: 'list' }
 *    { key, op: 'add', event }
 *    { key, op: 'edit', previous, event }
 *    { key, op: 'delete', previous }
 *
 *  An event is { id, start_date, end_date, start_time, duration, title, color }, all text,
 *  with '' for no value.
 *  event:    the new values. A field left out is empty, and at least one field other than
 *            id must have a value. title: at most 500 characters; other fields: 50.
 *            add: id is optional, 8 to 64 of A-Z a-z 0-9 _ - (a UUID fits). Send one, and
 *            repeat it when retrying, so that the event cannot be added twice.
 *            edit: id may be left out; if given it must equal previous.id.
 *  previous: the event exactly as the last reply gave it. previous.id is required.
 *
 * REPLY
 *  Always JSON, always with HTTP status 200 (a web app cannot set another), so test `ok`.
 *    list    { ok: true, events: [event, ...] }   in sheet order
 *    add     { ok: true, event }                  plus duplicate: true when the id was already
 *                                                 there; event is then what the sheet holds
 *    edit    { ok: true, event }
 *    delete  { ok: true }
 *    failure { ok: false, error }, where error is one of
 *      unauthorized     missing or wrong key, no key configured, or a GET request
 *      invalid_request  the request does not have the shape above
 *      conflict         the row differs from `previous`; `event` is the current version
 *      not_found        no row has that id any more
 *      missing_columns  `columns` lists the header names that are missing
 *      busy             another write is running; try again
 *      server_error     anything else; details are in the script's execution log
 *
 *  Values typed into the sheet come back in the standard forms (2027-01-03, 14:20, 1h 30m)
 *  where their meaning is unambiguous, and unchanged where it is not. The script checks only
 *  the shape of a request; whether an event is valid is decided by the calendar.
 *
 * @OnlyCurrentDoc
 */

var TAB_NAME = 'Events';
var KEY_PROPERTY = 'CALENDAR_KEY';
var COLUMNS = ['id', 'start_date', 'end_date', 'start_time', 'duration', 'title', 'color'];
var LOCK_WAIT_MS = 10000;
var MAX_BODY = 400000;
var MAX_TITLE = 500;
var MAX_VALUE = 50;
/** The most a cell can hold, so that any row can be sent back as `previous`. */
var MAX_CELL = 50000;
var NEW_ID = /^[A-Za-z0-9_-]{8,64}$/;

function doGet() {
  return reply_(refusal_('unauthorized'));
}

function doPost(e) {
  try {
    return reply_(handle_(e));
  } catch (error) {
    console.error(error.stack || String(error));
    return reply_(refusal_('server_error'));
  }
}

function handle_(e) {
  var request = parse_(e);
  if (!request) return refusal_('invalid_request');
  if (!authorised_(request.key)) return refusal_('unauthorized');

  if (request.op === 'list') return list_();
  if (request.op === 'add') {
    var added = newValues_(request.event);
    if (!added || (added.id && !NEW_ID.test(added.id))) return refusal_('invalid_request');
    return add_(added);
  }
  if (request.op === 'edit' || request.op === 'delete') {
    var previous = previousValues_(request.previous);
    if (!previous) return refusal_('invalid_request');
    if (request.op === 'delete') return change_(previous, remove_);
    var edited = newValues_(request.event);
    if (!edited || (edited.id && edited.id !== previous.id)) return refusal_('invalid_request');
    return change_(previous, function (table, row) {
      edited.id = row.event.id;
      write_(table, row.number, edited);
      return { ok: true, event: edited };
    });
  }
  return refusal_('invalid_request');
}

// ---- Requests ----

function parse_(e) {
  var body = e && e.postData && e.postData.contents;
  if (!body || body.length > MAX_BODY) return null;
  try {
    var request = JSON.parse(body);
    return isObject_(request) ? request : null;
  } catch (error) {
    return null;
  }
}

function isObject_(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** An event from a request in the standard form, or null if its shape is wrong. */
function eventValues_(given, limit) {
  if (!isObject_(given)) return null;
  var allowed = Object.keys(given).every(function (name) {
    return COLUMNS.indexOf(name) >= 0 && typeof given[name] === 'string' && given[name].length <= limit(name);
  });
  if (!allowed) return null;
  var event = {};
  COLUMNS.forEach(function (name) {
    event[name] = normalise_(name, given[name] || '');
  });
  return event;
}

function newValues_(given) {
  var event = eventValues_(given, function (name) {
    return name === 'title' ? MAX_TITLE : name === 'id' ? MAX_CELL : MAX_VALUE;
  });
  var blank =
    event &&
    COLUMNS.every(function (name) {
      return name === 'id' || !event[name];
    });
  return blank ? null : event;
}

function previousValues_(given) {
  var event = eventValues_(given, function () {
    return MAX_CELL;
  });
  return event && event.id ? event : null;
}

// ---- Operations ----

function list_() {
  var table = read_();
  if (table.missing) return missingColumns_(table.missing);
  if (rowsNeedingIds_(table.rows).length === 0) return { ok: true, events: events_(table.rows) };
  return locked_(function () {
    // Read again: another request may have written while this one waited.
    var table = read_();
    if (table.missing) return missingColumns_(table.missing);
    rowsNeedingIds_(table.rows).forEach(function (row) {
      row.event.id = Utilities.getUuid();
      store_(table, row.number, 'id', row.event.id);
    });
    return { ok: true, events: events_(table.rows) };
  });
}

function add_(event) {
  return locked_(function () {
    var table = read_();
    if (table.missing) return missingColumns_(table.missing);
    var existing = event.id && withId_(table.rows, event.id)[0];
    if (existing) return { ok: true, event: existing.event, duplicate: true };

    var number = table.sheet.getLastRow() + 1;
    if (number > table.sheet.getMaxRows()) table.sheet.insertRowAfter(table.sheet.getMaxRows());
    event.id = event.id || Utilities.getUuid();
    write_(table, number, event);
    return { ok: true, event: event };
  });
}

/** Applies `action` to the row the user saw, unless it has changed or gone since. */
function change_(previous, action) {
  return locked_(function () {
    var table = read_();
    if (table.missing) return missingColumns_(table.missing);
    var candidates = withId_(table.rows, previous.id);
    if (!candidates.length) return refusal_('not_found');
    // An id copied by hand can be on several rows: take the one that is still as seen.
    var row = candidates.filter(function (candidate) {
      return same_(candidate.event, previous);
    })[0];
    if (!row) return { ok: false, error: 'conflict', event: candidates[0].event };
    return action(table, row);
  });
}

function remove_(table, row) {
  var sheet = table.sheet;
  // Sheets will not delete the last row below a frozen header.
  if (sheet.getMaxRows() <= 2) sheet.insertRowAfter(sheet.getMaxRows());
  sheet.deleteRow(row.number);
  return { ok: true };
}

function withId_(rows, id) {
  return rows.filter(function (row) {
    return row.event.id === id;
  });
}

/** Compares both sides in the standard form, so that formatting alone is not a change. */
function same_(a, b) {
  return COLUMNS.every(function (name) {
    return normalise_(name, a[name]) === normalise_(name, b[name]);
  });
}

/** Rows with no id, or with the id of a row above them (a row copied by hand). */
function rowsNeedingIds_(rows) {
  var seen = Object.create(null);
  return rows.filter(function (row) {
    var id = row.event.id;
    if (!id || seen[id]) return true;
    seen[id] = true;
    return false;
  });
}

function events_(rows) {
  return rows.map(function (row) {
    return row.event;
  });
}

/** The sheet's columns and its non-empty event rows, every value as text in the standard form. */
function read_() {
  var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = spreadsheet.getSheetByName(TAB_NAME) || spreadsheet.getSheets()[0];
  var range = sheet.getDataRange();
  var values = range.getValues();
  var shown = range.getDisplayValues();
  var timeZone = spreadsheet.getSpreadsheetTimeZone();

  var headers = shown[0].map(function (header) {
    return header.trim().toLowerCase().replace(/ +/g, '_');
  });
  var columns = {};
  var missing = COLUMNS.filter(function (name) {
    columns[name] = headers.indexOf(name) + 1;
    return !columns[name];
  });
  if (missing.length) return { missing: missing };

  var rows = [];
  for (var r = 1; r < values.length; r++) {
    var event = {};
    var empty = true;
    COLUMNS.forEach(function (name) {
      var c = columns[name] - 1;
      var text = cellText_(name, values[r][c], shown[r][c], timeZone);
      if (name !== 'id' && shown[r][c].trim() !== '') empty = false;
      event[name] = text;
    });
    if (!empty || event.id) rows.push({ number: r + 1, event: event });
  }
  return { sheet: sheet, columns: columns, rows: rows };
}

/** Writes one value as plain text, so that Sheets neither converts nor calculates it. */
function store_(table, row, column, text) {
  var cell = table.sheet.getRange(row, table.columns[column]);
  cell.setNumberFormat('@');
  // A leading apostrophe marks the rest as literal text and is not part of the value.
  cell.setValue(/^[=+']/.test(text) ? "'" + text : text);
}

/** Writes an event's columns, the id last, so that a half-written row is not taken as added. */
function write_(table, row, event) {
  COLUMNS.slice(1)
    .concat('id')
    .forEach(function (name) {
      store_(table, row, name, event[name]);
    });
}

/** Runs `action` while no other request can write. */
function locked_(action) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_WAIT_MS)) return refusal_('busy');
  try {
    return action();
  } finally {
    try {
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }
  }
}

// ---- Reading cells ----

var MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

function cellText_(column, value, shown, timeZone) {
  if (Object.prototype.toString.call(value) === '[object Date]') {
    var isDateColumn = column === 'start_date' || column === 'end_date';
    // Only a whole day becomes a date: a time of day, or a bare time (1899), would be lost or invented.
    if (isDateColumn) {
      var parts = Utilities.formatDate(value, timeZone, 'yyyy-MM-dd HH:mm').split(' ');
      return parts[0] > '1900' && parts[1] === '00:00' ? parts[0] : shown.trim();
    }
    // A time typed as a duration ("1:30") is hours and minutes. Text such as "1:30" is left alone.
    var clock = column === 'duration' && /^(\d+):(\d\d)(:00)?$/.exec(shown.trim());
    if (clock) return duration_(Number(clock[1]), Number(clock[2]));
  }
  // Text is read from the value; numbers, dates and the like as the sheet displays them.
  return normalise_(column, typeof value === 'string' ? value : shown);
}

/** The standard form of one value. Anything not clearly understood is returned as it is. */
function normalise_(column, value) {
  var text = value.replace(/\r\n?/g, '\n').trim();
  if (column === 'title') return text;
  if (text === '-') return '';
  if (column === 'start_date' || column === 'end_date') return date_(text) || text;
  if (column === 'start_time') return time_(text) || text;
  if (column === 'duration') return spelledDuration_(text) || text;
  return text;
}

function date_(text) {
  var year, month, day, match;
  if ((match = /^(\d{4})([-\/])(\d{1,2})\2(\d{1,2})$/.exec(text))) {
    year = Number(match[1]);
    month = Number(match[3]);
    day = Number(match[4]);
  } else if ((match = /^(\d{1,2}) ([a-z]+) (\d{4})$/i.exec(text))) {
    year = Number(match[3]);
    month = month_(match[2]);
    day = Number(match[1]);
  } else if ((match = /^([a-z]+) (\d{1,2}),? (\d{4})$/i.exec(text))) {
    year = Number(match[3]);
    month = month_(match[1]);
    day = Number(match[2]);
  } else {
    return null;
  }
  var real = new Date(Date.UTC(year, month - 1, day));
  if (real.getUTCMonth() !== month - 1 || real.getUTCDate() !== day) return null;
  return year + '-' + two_(month) + '-' + two_(day);
}

/** 1 to 12 for a month name or its first three letters, otherwise 0. */
function month_(name) {
  var wanted = name.toLowerCase();
  for (var i = 0; i < 12; i++) {
    if (wanted === MONTHS[i] || wanted === MONTHS[i].slice(0, 3)) return i + 1;
  }
  return 0;
}

function time_(text) {
  var match = /^(\d{1,2})(?::(\d\d)(?::00)?)? ?(am|pm)?$/i.exec(text);
  if (!match || (match[2] === undefined && !match[3])) return null;
  var hour = Number(match[1]);
  var minute = Number(match[2] || 0);
  if (match[3]) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (match[3].toLowerCase() === 'pm' ? 12 : 0);
  }
  return hour < 24 && minute < 60 ? two_(hour) + ':' + two_(minute) : null;
}

/** "1 hr 30 mins" to "1h 30m". Only the spelling changes, never the numbers. */
function spelledDuration_(text) {
  var match = /^(?:(\d+) ?(?:h|hr|hrs|hour|hours))? ?(?:(\d+) ?(?:m|min|mins|minute|minutes))?$/i.exec(text);
  if (!text || !match) return null;
  return [match[1] && match[1] + 'h', match[2] && match[2] + 'm'].filter(Boolean).join(' ');
}

function duration_(hours, minutes) {
  return [hours && hours + 'h', minutes && minutes + 'm'].filter(Boolean).join(' ') || '0m';
}

function two_(number) {
  return (number < 10 ? '0' : '') + number;
}

function missingColumns_(columns) {
  return { ok: false, error: 'missing_columns', columns: columns };
}

function authorised_(given) {
  var key = PropertiesService.getScriptProperties().getProperty(KEY_PROPERTY);
  if (!key || typeof given !== 'string' || given.length !== key.length) return false;
  var difference = 0;
  for (var i = 0; i < key.length; i++) difference |= key.charCodeAt(i) ^ given.charCodeAt(i);
  return difference === 0;
}

function refusal_(error) {
  return { ok: false, error: error };
}

function reply_(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}
