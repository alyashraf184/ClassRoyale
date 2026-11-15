import assert from 'node:assert/strict';
import test from 'node:test';
import { CSV_BOM, csvCell, csvFilename, formatCsvDateTime, toCsv } from '../src/utils/csvExport.js';

// Person 7 CSV writer (reqs 126, 127). No database needed.
test('P7 CSV export writer', async (t) => {
  await t.test('starts with a UTF-8 BOM, uses CRLF and ends with a newline', () => {
    const csv = toCsv([{ a: 1 }, { a: 2 }], [{ header: 'A', value: (row) => row.a }]);
    assert.ok(csv.startsWith(CSV_BOM));
    assert.equal(csv, `${CSV_BOM}A\r\n1\r\n2\r\n`);
    assert.equal(Buffer.from(csv, 'utf8').subarray(0, 3).toString('hex'), 'efbbbf');
  });

  await t.test('an empty export still has its header row', () => {
    assert.equal(toCsv([], [{ header: 'Student ID', value: () => 'x' }, { header: 'Name', value: () => 'y' }]), `${CSV_BOM}Student ID,Name\r\n`);
    assert.throws(() => toCsv([], []));
  });

  await t.test('commas, quotes, line breaks and edge spaces are quoted correctly', () => {
    assert.equal(csvCell('plain'), 'plain');
    assert.equal(csvCell('a,b'), '"a,b"');
    assert.equal(csvCell('say "hi"'), '"say ""hi"""');
    assert.equal(csvCell('line1\nline2'), '"line1\nline2"');
    assert.equal(csvCell('a\r\nb'), '"a\r\nb"');
    assert.equal(csvCell(' padded '), '" padded "');
  });

  await t.test('formula-like text is neutralised with a leading quote', () => {
    for (const text of ['=SUM(A1:A9)', '+1', '-2+3', '@cmd', '\tx', '\rx']) {
      assert.ok(csvCell(text).replace(/^"/, '').startsWith(`'${text[0]}`), text);
    }
    assert.equal(csvCell('=HYPERLINK("http://x","y")'), `"'=HYPERLINK(""http://x"",""y"")"`);
    assert.equal(csvCell('a=b'), 'a=b', 'only a leading character counts');
    assert.equal(csvCell('64-12345'), '64-12345');
  });

  await t.test('numbers, booleans, dates and empty values are written plainly', () => {
    assert.equal(csvCell(-5), '-5', 'real numbers are not prefixed');
    assert.equal(csvCell(3.5), '3.5');
    assert.equal(csvCell(Number.NaN), '');
    assert.equal(csvCell(true), 'true');
    assert.equal(csvCell(null), '');
    assert.equal(csvCell(undefined), '');
    assert.equal(csvCell(new Date('2026-10-01T10:00:00Z')), '2026-10-01T10:00:00.000Z');
    assert.equal(csvCell(new Date('nope')), '');
  });

  await t.test('Arabic and other non-ASCII text is kept as UTF-8', () => {
    const csv = toCsv([{ name: 'منى عادل' }], [{ header: 'Name', value: (row) => row.name }]);
    assert.ok(csv.includes('منى عادل'));
  });

  await t.test('dates and filenames use the university time zone', () => {
    assert.equal(formatCsvDateTime('2026-10-01T10:00:00Z', 'Africa/Cairo'), '2026-10-01 13:00:00');
    assert.equal(formatCsvDateTime(null), '');
    assert.equal(formatCsvDateTime('nope'), '');
    assert.equal(csvFilename('schedule-activity-history', new Date('2026-10-01T10:00:00Z'), 'Africa/Cairo'), 'schedule-activity-history-20261001-130000.csv');
    assert.match(csvFilename('bad "name"/x'), /^badnamex-\d{8}-\d{6}\.csv$/);
  });
});
