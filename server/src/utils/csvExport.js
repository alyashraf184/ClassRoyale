// Person 7 (reqs 126, 127): a small CSV writer for exports. No dependency.
//
//   toCsv(rows, columns) -> string
//   columns: [{ header: 'Student ID', value: (row) => row.student.studentId }, ...]
//
// The result is RFC 4180 CSV with CRLF line endings, prefixed with a UTF-8 BOM so Excel
// opens it as UTF-8 (Arabic names stay readable). Values are made safe in two ways:
//   - quoting: a field containing a comma, quote, CR or LF, or starting/ending with a
//     space, is wrapped in quotes and its quotes are doubled;
//   - CSV injection: text that a spreadsheet would run as a formula gets a leading single
//     quote, so it is shown as text. That is text whose first non-whitespace character is
//     = + - @ (spreadsheets skip leading spaces, so " =1+1" counts), and text starting with
//     a tab or carriage return. Real numbers are left as numbers (-5 stays -5), and so is
//     text that is just a plain negative number ("-5", "-0.50"): it cannot run anything
//     and spreadsheets read it as a number.

export const CSV_BOM = '﻿';
const FORMULA_START = /^\s*[=+\-@]|^[\t\r]/;
const PLAIN_NEGATIVE_NUMBER = /^-\d+(\.\d+)?$/;
const NEEDS_QUOTES = /[",\r\n]|^\s|\s$/;

function cellText(value) {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString();
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  const text = String(value);
  return FORMULA_START.test(text) && !PLAIN_NEGATIVE_NUMBER.test(text) ? `'${text}` : text;
}

export function csvCell(value) {
  const text = cellText(value);
  return NEEDS_QUOTES.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv(rows, columns) {
  if (!Array.isArray(columns) || !columns.length) throw new Error('At least one CSV column is required.');
  const lines = [columns.map((column) => csvCell(column.header)).join(',')];
  for (const row of rows) lines.push(columns.map((column) => csvCell(column.value(row))).join(','));
  return `${CSV_BOM}${lines.join('\r\n')}\r\n`;
}

// Streaming (req 127): the same text as toCsv, one piece at a time, so large exports never
// have to be held in memory. csvHeader(columns) followed by csvRow(row, columns) for each
// row is exactly toCsv(rows, columns): the BOM, the header line, then one CRLF-terminated
// line per row.
export function csvHeader(columns) {
  if (!Array.isArray(columns) || !columns.length) throw new Error('At least one CSV column is required.');
  return `${CSV_BOM}${columns.map((column) => csvCell(column.header)).join(',')}\r\n`;
}

export function csvRow(row, columns) {
  return `${columns.map((column) => csvCell(column.value(row))).join(',')}\r\n`;
}

// "2026-10-01 13:00:00" in the university's time zone: unambiguous and read by Excel as a date.
export function formatCsvDateTime(value, timeZone = process.env.UNIVERSITY_TIMEZONE ?? 'Africa/Cairo') {
  if (value === null || value === undefined) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).format(date);
}

// e.g. schedule-activity-history-20261001-130000.csv (university time zone). Letters,
// digits and hyphens only, so it is safe inside a Content-Disposition header.
export function csvFilename(prefix, now = new Date(), timeZone = process.env.UNIVERSITY_TIMEZONE ?? 'Africa/Cairo') {
  const stamp = formatCsvDateTime(now, timeZone).replace(/[-:]/g, '').replace(' ', '-');
  return `${prefix.replace(/[^A-Za-z0-9-]/g, '')}-${stamp}.csv`;
}
