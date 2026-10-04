export class CsvFormatError extends Error {}

// Minimal RFC 4180 parser: quoted fields, escaped quotes, commas/newlines inside quotes, CRLF and a BOM.
// Returns the non-blank records with the line each one starts on.
export function parseCsv(input) {
  const text = input.replace(/^﻿/, '');
  const records = [];
  let fields = [];
  let field = '';
  let inQuotes = false;
  let line = 1;
  let startLine = 1;

  const endRecord = () => {
    fields.push(field);
    if (fields.some((value) => value.trim() !== '')) records.push({ line: startLine, fields });
    fields = [];
    field = '';
  };

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        if (char === '\n') line += 1;
        field += char;
      }
    } else if (char === '"' && field === '') {
      inQuotes = true;
    } else if (char === ',') {
      fields.push(field);
      field = '';
    } else if (char === '\n') {
      endRecord();
      line += 1;
      startLine = line;
    } else if (char !== '\r') {
      field += char;
    }
  }

  if (inQuotes) throw new CsvFormatError('A quoted value is never closed (missing closing quote).');
  if (field !== '' || fields.length) endRecord();
  return records;
}
