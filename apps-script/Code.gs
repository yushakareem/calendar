/**
 * Sheet script for the calendar: lists, adds, edits and deletes the events in this sheet,
 * and the categories they belong to.
 *
 * INSTALL (once)
 *  1. The tab holding the events is named "Events" (without one, the first tab is used).
 *     Row 1 names the columns, in any order:
 *       id  start_date  end_date  start_time  duration  title  color
 *     Other columns are allowed and left alone. The script adds a "category" column, and
 *     a "Categories" tab with the columns "name" and "color", when they are missing.
 *  2. In the sheet: Extensions > Apps Script. Replace the contents of Code.gs with this file.
 *  3. Project Settings > Script Properties: add CALENDAR_KEY, a long random value.
 *     Never write it in this file. Without it every request is refused.
 *  4. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone.
 *     Approve the permission request and keep the web app URL private.
 *
 * UPDATE (after this file has changed)
 *  1. In the sheet: Extensions > Apps Script. Replace the whole of Code.gs with this file
 *     and press Save.
 *  2. Deploy > Manage deployments > edit (pencil) > Version: New version > Deploy.
 *     Not "New deployment": that would change the address. Editing the existing one keeps
 *     the address and the key, so the calendar and its password go on working.
 *  The new column and tab appear the next time the calendar loads.
 *
 * REQUEST
 *  POST a JSON body with Content-Type text/plain, so that a browser sends no preflight:
 *    fetch(url, { method: 'POST', body: JSON.stringify(request) })
 *
 *    { key, op: 'list' }
 *    { key, op: 'add', event }
 *    { key, op: 'edit', previous, event }
 *    { key, op: 'delete', previous }
 *    { key, op: 'add_category', category }
 *    { key, op: 'edit_category', previous, category }
 *    { key, op: 'delete_category', previous }
 *
 *  An event is { id, start_date, end_date, start_time, duration, title, color, category },
 *  all text, with '' for no value.
 *  event:    the new values. A field left out is empty, and at least one field other than
 *            id must have a value. title: at most 500 characters; other fields: 50.
 *            add: id is optional, 8 to 64 of A-Z a-z 0-9 _ - (a UUID fits). Send one, and
 *            repeat it when retrying, so that the event cannot be added twice.
 *            edit: id may be left out; if given it must equal previous.id. color and
 *            category, left out, stay as they are.
 *  previous: the event exactly as the last reply gave it. previous.id is required.
 *
 *  A category is { name, color }, both text. An event names its category; names are
 *  compared ignoring capitals and surrounding spaces.
 *  An event's category must be in the list when it is being chosen. An edit whose
 *  event.category equals previous.category does not choose one: the row keeps what it
 *  has now, so that a rename or another person's choice is not undone.
 *  category: name of 1 to 40 characters on one line, not "-"; at most 30 categories.
 *            A name longer than that, typed into the sheet, may be kept.
 *  previous: the category exactly as the last reply gave it.
 *  Renaming a category renames it on its events; deleting it leaves them without one.
 *  Both write the events first, so that sending the same request again finishes the job.
 *
 * REPLY
 *  Always JSON, always with HTTP status 200 (a web app cannot set another), so test `ok`.
 *    list    { ok: true, events: [event, ...], categories: [category, ...] }   in sheet order
 *    add     { ok: true, event }                  plus duplicate: true when the id was already
 *                                                 there; event is then what the sheet holds
 *    edit    { ok: true, event }
 *    delete  { ok: true }
 *    add_category, edit_category, delete_category
 *            { ok: true, categories }             add_category: plus duplicate: true when
 *                                                 that name and colour were already there
 *    failure { ok: false, error }, where error is one of
 *      unauthorized      missing or wrong key, no key configured, or a GET request
 *      invalid_request   the request does not have the shape above
 *      conflict          the row differs from `previous`; `event`, or `category`, is the
 *                        current version
 *      not_found         no row has that id, or no category has that name, any more
 *      unknown_category  the category chosen for an event is not in the list
 *      name_taken        another category has that name
 *      too_many          there are already 30 categories
 *      missing_columns   `columns` lists the header names that are missing
 *      busy              another write is running; try again
 *      server_error      anything else; details are in the script's execution log
 *    Refusals about a category also carry `categories`, the current list.
 *
 *  An older calendar, which knows nothing of categories, works with this script: it never
 *  sends `category`, so its edits leave every category as it is.
 *
 *  Values typed into the sheet come back in the standard forms (2027-01-03, 14:20, 1h 30m)
 *  where their meaning is unambiguous, and unchanged where it is not. The script checks only
 *  the shape of a request; whether an event or a colour is valid is decided by the calendar.
 *
 * @OnlyCurrentDoc
 */

var TAB_NAME = 'Events';
var KEY_PROPERTY = 'CALENDAR_KEY';
var CATEGORY_TAB = 'Categories';
var CATEGORY_COLUMNS = ['name', 'color'];
/** What the sheet must have. */
var COLUMNS = ['id', 'start_date', 'end_date', 'start_time', 'duration', 'title', 'color'];
/** What an event has. The script adds the "category" column itself. */
var FIELDS = COLUMNS.concat('category');
/** Left out of an edit, these stay as they are. */
var KEPT = ['color', 'category'];
var LOCK_WAIT_MS = 10000;
var MAX_BODY = 400000;
var MAX_TITLE = 500;
var MAX_VALUE = 50;
var MAX_CATEGORY_NAME = 40;
var MAX_CATEGORIES = 30;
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
    if (request.op === 'delete') return delete_(previous);
    var edited = newValues_(request.event);
    if (!edited || (edited.id && edited.id !== previous.id)) return refusal_('invalid_request');
    return edit_(previous, edited);
  }
  if (request.op === 'add_category') {
    var category = categoryValues_(request.category);
    return category && validName_(category.name) ? addCategory_(category) : refusal_('invalid_request');
  }
  if (request.op === 'edit_category' || request.op === 'delete_category') {
    var seen = categoryValues_(request.previous);
    if (!seen) return refusal_('invalid_request');
    if (request.op === 'delete_category') return deleteCategory_(seen);
    var next = categoryValues_(request.category);
    // A long name typed by hand may be kept while its colour is changed.
    if (!next || !(validName_(next.name) || next.name === seen.name)) return refusal_('invalid_request');
    return editCategory_(seen, next);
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
    return FIELDS.indexOf(name) >= 0 && typeof given[name] === 'string' && given[name].length <= limit(name);
  });
  if (!allowed) return null;
  var event = {};
  FIELDS.forEach(function (name) {
    // One of KEPT that was not sent stays absent, so that it is neither compared nor written.
    if (KEPT.indexOf(name) >= 0 && !given.hasOwnProperty(name)) return;
    event[name] = normalise_(name, given[name] || '');
  });
  return event;
}

function newValues_(given) {
  var event = eventValues_(given, function (name) {
    // A category has to be in the list, which is the check on it.
    return name === 'title' ? MAX_TITLE : name === 'id' || name === 'category' ? MAX_CELL : MAX_VALUE;
  });
  var blank =
    event &&
    FIELDS.every(function (name) {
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

/** A category from a request, or null if its shape is wrong. */
function categoryValues_(given) {
  if (!isObject_(given)) return null;
  var allowed = Object.keys(given).every(function (name) {
    return CATEGORY_COLUMNS.indexOf(name) >= 0 && typeof given[name] === 'string' && given[name].length <= MAX_CELL;
  });
  if (!allowed) return null;
  return { name: normalise_('name', given.name || ''), color: normalise_('color', given.color || '') };
}

function validName_(name) {
  return name.length > 0 && name.length <= MAX_CATEGORY_NAME && !/[\u0000-\u001f\u007f\u2028\u2029]/.test(name);
}

// ---- Operations ----

function list_() {
  var events = read_();
  if (events.missing) return missingColumns_(events.missing);
  var categories = readCategories_();
  var complete = events.columns.category && categories.columns;
  if (complete && rowsNeedingIds_(events.rows).length === 0) return listing_(events, categories);
  return locked_(function () {
    // Read again: another request may have written while this one waited.
    var tables = prepare_();
    if (tables.refusal) return tables.refusal;
    rowsNeedingIds_(tables.events.rows).forEach(function (row) {
      row.event.id = Utilities.getUuid();
      store_(tables.events, row.number, 'id', row.event.id);
    });
    return listing_(tables.events, tables.categories);
  });
}

function listing_(events, categories) {
  return { ok: true, events: events_(events.rows), categories: categories_(categories.rows) };
}

function add_(event) {
  return locked_(function () {
    var tables = prepare_();
    if (tables.refusal) return tables.refusal;
    var table = tables.events;
    var existing = event.id && withId_(table.rows, event.id)[0];
    if (existing) return { ok: true, event: existing.event, duplicate: true };
    event.color = event.color || '';
    event.category = event.category || '';
    if (event.category) {
      var category = named_(tables.categories.rows, event.category)[0];
      if (!category) return refusal_('unknown_category');
      event.category = category.category.name;
    }

    var number = nextRow_(table.sheet);
    event.id = event.id || Utilities.getUuid();
    write_(table, number, event);
    return { ok: true, event: event };
  });
}

function edit_(previous, edited) {
  // Sending back the category that was seen is not choosing it: the row keeps its own.
  var chosen = edited.category !== undefined && key_(edited.category) !== key_(previous.category || '');
  if (!chosen) delete edited.category;
  return change_(previous, edited.category, function (tables, row) {
    if (edited.category) {
      var category = named_(tables.categories.rows, edited.category)[0];
      if (!category) return refusal_('unknown_category');
      edited.category = category.category.name;
    }
    edited.id = row.event.id;
    write_(tables.events, row.number, edited);
    FIELDS.forEach(function (name) {
      if (edited[name] === undefined) edited[name] = row.event[name];
    });
    return { ok: true, event: edited };
  });
}

function delete_(previous) {
  return change_(previous, '', function (tables, row) {
    return remove_(tables.events, row);
  });
}

/**
 * Applies `action` to the row the user saw, unless it has changed or gone since.
 * `wanted` is the category being given to it, or undefined if it keeps its own.
 */
function change_(previous, wanted, action) {
  return locked_(function () {
    var tables = prepare_();
    if (tables.refusal) return tables.refusal;
    var candidates = withId_(tables.events.rows, previous.id);
    if (!candidates.length) return refusal_('not_found');
    // An id copied by hand can be on several rows: take the one that is still as seen.
    var row = candidates.filter(function (candidate) {
      return same_(candidate.event, previous) && !recategorised_(candidate.event, previous, wanted, tables.categories.rows);
    })[0];
    if (!row) return { ok: false, error: 'conflict', event: candidates[0].event };
    return action(tables, row);
  });
}

function remove_(table, row) {
  var sheet = table.sheet;
  // Sheets will not delete the last row below a frozen header.
  if (sheet.getMaxRows() <= 2) sheet.insertRowAfter(sheet.getMaxRows());
  sheet.deleteRow(row.number);
  return { ok: true };
}

/** The row below the last one in use, made if the sheet ends there. */
function nextRow_(sheet) {
  var number = sheet.getLastRow() + 1;
  if (number > sheet.getMaxRows()) sheet.insertRowAfter(sheet.getMaxRows());
  return number;
}

function withId_(rows, id) {
  return rows.filter(function (row) {
    return row.event.id === id;
  });
}

/** Compares both sides in the standard form, so that formatting alone is not a change. */
function same_(current, previous) {
  return COLUMNS.every(function (name) {
    return previous[name] === undefined || normalise_(name, current[name]) === normalise_(name, previous[name]);
  });
}

/**
 * Whether someone else has given the row another category than the one it had when
 * seen. A rename or a deletion is not that: the name that was seen is then gone.
 */
function recategorised_(current, previous, wanted, categories) {
  if (wanted === undefined || previous.category === undefined) return false;
  var now = key_(current.category);
  if (now === key_(previous.category) || now === key_(wanted)) return false;
  return !previous.category || named_(categories, previous.category).length > 0;
}

// ---- Categories ----

function addCategory_(category) {
  return locked_(function () {
    var tables = prepare_();
    if (tables.refusal) return tables.refusal;
    var table = tables.categories;
    var existing = named_(table.rows, category.name)[0];
    if (existing) {
      var same = existing.category.name === category.name && key_(existing.category.color) === key_(category.color);
      if (!same) return categoryRefusal_('name_taken', table.rows);
      return { ok: true, duplicate: true, categories: categories_(table.rows) };
    }
    if (table.rows.length >= MAX_CATEGORIES) return categoryRefusal_('too_many', table.rows);
    var number = nextRow_(table.sheet);
    writeCategory_(table, number, category);
    table.rows.push({ number: number, category: category });
    return { ok: true, categories: categories_(table.rows) };
  });
}

function editCategory_(previous, next) {
  return changeCategory_(previous, function (tables, row, shared) {
    var table = tables.categories;
    var renamed = key_(next.name) !== key_(row.category.name);
    if (renamed && named_(table.rows, next.name).length) return categoryRefusal_('name_taken', table.rows);
    if (!shared && next.name !== row.category.name) recategorise_(tables.events, row.category.name, next.name);
    writeCategory_(table, row.number, next);
    row.category = next;
    return { ok: true, categories: categories_(table.rows) };
  });
}

function deleteCategory_(previous) {
  return changeCategory_(previous, function (tables, row, shared) {
    var table = tables.categories;
    if (!shared) recategorise_(tables.events, row.category.name, '');
    remove_(table, row);
    return {
      ok: true,
      categories: categories_(
        table.rows.filter(function (other) {
          return other !== row;
        })
      ),
    };
  });
}

/** As change_, for a category. `shared` says that another row has the same name. */
function changeCategory_(previous, action) {
  return locked_(function () {
    var tables = prepare_();
    if (tables.refusal) return tables.refusal;
    var rows = tables.categories.rows;
    var candidates = named_(rows, previous.name);
    if (!candidates.length) return categoryRefusal_('not_found', rows);
    var row = candidates.filter(function (candidate) {
      return candidate.category.name === previous.name && key_(candidate.category.color) === key_(previous.color);
    })[0];
    if (!row) {
      var refusal = categoryRefusal_('conflict', rows);
      refusal.category = candidates[0].category;
      return refusal;
    }
    return action(tables, row, candidates.length > 1);
  });
}

/** Gives every event of one category another, or none, in one write. */
function recategorise_(table, from, to) {
  var column = columnName_(table.columns.category);
  var cells = table.rows
    .filter(function (row) {
      return key_(row.event.category) === key_(from);
    })
    .map(function (row) {
      return column + row.number;
    });
  if (cells.length) table.sheet.getRangeList(cells).setNumberFormat('@').setValue(literal_(to));
}

function writeCategory_(table, number, category) {
  CATEGORY_COLUMNS.forEach(function (name) {
    store_(table, number, name, category[name]);
  });
}

function named_(rows, name) {
  return rows.filter(function (row) {
    return key_(row.category.name) === key_(name);
  });
}

function categories_(rows) {
  return rows.map(function (row) {
    return row.category;
  });
}

/** What names are compared by: capitals and surrounding spaces do not count. */
function key_(text) {
  return text.trim().toLowerCase();
}

function categoryRefusal_(error, rows) {
  return { ok: false, error: error, categories: categories_(rows) };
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

// ---- The sheet ----

/**
 * Both tables, with the "category" column and the "Categories" tab made if they were
 * missing; or the refusal to give instead. Only called under the lock.
 */
function prepare_() {
  var events = read_();
  if (events.missing) return { refusal: missingColumns_(events.missing) };
  if (!events.columns.category) events.columns.category = addColumn_(events.sheet, 'category');

  var categories = readCategories_();
  if (!categories.columns) {
    var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    // Added last, so that the first tab stays the first.
    var sheet = categories.sheet || spreadsheet.insertSheet(CATEGORY_TAB, spreadsheet.getSheets().length);
    var headers = categories.headers || [];
    CATEGORY_COLUMNS.forEach(function (name) {
      if (headers.indexOf(name) < 0) addColumn_(sheet, name);
    });
    categories = readCategories_();
  }
  return { events: events, categories: categories };
}

/** Adds a column of plain text after the last one in use. */
function addColumn_(sheet, name) {
  var column = sheet.getLastColumn() + 1;
  if (column > sheet.getMaxColumns()) sheet.insertColumnAfter(sheet.getMaxColumns());
  sheet.getRange(1, column, sheet.getMaxRows(), 1).setNumberFormat('@');
  sheet.getRange(1, column).setValue(name);
  return column;
}

function headers_(row) {
  return row.map(function (header) {
    return header.trim().toLowerCase().replace(/ +/g, '_');
  });
}

/** The events' columns and non-empty rows, every value as text in the standard form. */
function read_() {
  var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var sheet =
    spreadsheet.getSheetByName(TAB_NAME) ||
    spreadsheet.getSheets().filter(function (tab) {
      return tab.getName() !== CATEGORY_TAB;
    })[0];
  var range = sheet.getDataRange();
  var values = range.getValues();
  var shown = range.getDisplayValues();
  var timeZone = spreadsheet.getSpreadsheetTimeZone();

  var headers = headers_(shown[0]);
  var columns = {};
  FIELDS.forEach(function (name) {
    columns[name] = headers.indexOf(name) + 1;
  });
  var missing = COLUMNS.filter(function (name) {
    return !columns[name];
  });
  if (missing.length) return { missing: missing };

  var rows = [];
  for (var r = 1; r < values.length; r++) {
    var event = {};
    var empty = true;
    FIELDS.forEach(function (name) {
      var c = columns[name] - 1;
      if (c < 0) {
        event[name] = '';
        return;
      }
      // A row with nothing but a category is not an event.
      if (name !== 'id' && name !== 'category' && shown[r][c].trim() !== '') empty = false;
      event[name] = cellText_(name, values[r][c], shown[r][c], timeZone);
    });
    if (!empty || event.id) rows.push({ number: r + 1, event: event });
  }
  return { sheet: sheet, columns: columns, rows: rows };
}

/** The categories with a name. No `columns` if the tab or a column is still to be made. */
function readCategories_() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CATEGORY_TAB);
  if (!sheet) return { rows: [] };
  var shown = sheet.getDataRange().getDisplayValues();
  var headers = headers_(shown[0]);
  var columns = { name: headers.indexOf('name') + 1, color: headers.indexOf('color') + 1 };
  if (!columns.name || !columns.color) return { sheet: sheet, headers: headers, rows: [] };

  var rows = [];
  for (var r = 1; r < shown.length; r++) {
    var category = {
      name: normalise_('name', shown[r][columns.name - 1]),
      color: normalise_('color', shown[r][columns.color - 1]),
    };
    if (category.name) rows.push({ number: r + 1, category: category });
  }
  return { sheet: sheet, columns: columns, rows: rows };
}

/** A leading apostrophe marks the rest as literal text and is not part of the value. */
function literal_(text) {
  return /^[=+']/.test(text) ? "'" + text : text;
}

/** 1 is A, 27 is AA. */
function columnName_(column) {
  var name = '';
  for (; column > 0; column = Math.floor((column - 1) / 26)) name = String.fromCharCode(65 + ((column - 1) % 26)) + name;
  return name;
}

/** Writes one value as plain text, so that Sheets neither converts nor calculates it. */
function store_(table, row, column, text) {
  var cell = table.sheet.getRange(row, table.columns[column]);
  cell.setNumberFormat('@');
  cell.setValue(literal_(text));
}

/** Writes the fields an event has, the id last, so that a half-written row is not taken as added. */
function write_(table, row, event) {
  FIELDS.slice(1)
    .concat('id')
    .forEach(function (name) {
      if (event[name] !== undefined) store_(table, row, name, event[name]);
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
