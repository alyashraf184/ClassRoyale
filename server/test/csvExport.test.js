import assert from 'node:assert/strict';
import test from 'node:test';
import { CSV_BOM, csvCell, csvFilename, csvHeader, csvRow, formatCsvDateTime, toCsv } from '../src/utils/csvExport.js';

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

  await t.test('formulas hidden behind leading whitespace are neutralised too', () => {
    assert.equal(csvCell(' =1+1'), `' =1+1`);
    assert.equal(csvCell('   +SUM(A1)'), `'   +SUM(A1)`);
    assert.equal(csvCell(' @cmd'), `' @cmd`);
    assert.equal(csvCell('\t=1'), `'\t=1`);
    assert.equal(csvCell('\r=1'), `"'\r=1"`, 'prefixed, then quoted because of the carriage return');
    assert.equal(csvCell('\tplain'), `'\tplain`, 'a leading tab is always prefixed');
    assert.equal(csvCell(' \t-2+3'), `' \t-2+3`);
  });

  await t.test('negative numbers stay numbers; other text starting with "-" is neutralised', () => {
    assert.equal(csvCell(-5), '-5', 'a real number');
    assert.equal(csvCell('-5'), '-5', 'text that is just a negative number');
    assert.equal(csvCell('-0.50'), '-0.50');
    assert.equal(csvCell('-2+3'), `'-2+3`);
    assert.equal(csvCell('-5e3'), `'-5e3`, 'only plain digits count as a number');
    assert.equal(csvCell('--5'), `'--5`);
    assert.equal(csvCell(' -5'), `' -5`, 'a padded number is text');
  });

  await t.test('normal text is unchanged', () => {
    for (const text of ['Mona Adel', 'TX-1001', '64-12345', 'a=b', 'paid', 'منى عادل', '5', '1.5', 'x - y']) {
      assert.equal(csvCell(text), text, text);
    }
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

  await t.test('csvHeader + csvRow stream exactly the same text as toCsv', () => {
    const columns = [{ header: 'Name', value: (row) => row.name }, { header: 'Note, "quoted"', value: (row) => row.note }, { header: 'N', value: (row) => row.n }];
    const rowSets = [
      [],
      [{ name: 'منى عادل', note: '=1+1', n: -5 }],
      [{ name: 'a,b', note: 'line1\nline2', n: 0 }, { name: ' padded ', note: null, n: 3.5 }, { name: '@x', note: 'say "hi"', n: undefined }],
    ];
    for (const rows of rowSets) {
      const streamed = csvHeader(columns) + rows.map((row) => csvRow(row, columns)).join('');
      assert.equal(streamed, toCsv(rows, columns));
      assert.ok(Buffer.from(streamed, 'utf8').equals(Buffer.from(toCsv(rows, columns), 'utf8')));
    }
    assert.throws(() => csvHeader([]));
  });

  await t.test('dates and filenames use the university time zone', () => {
    assert.equal(formatCsvDateTime('2026-10-01T10:00:00Z', 'Africa/Cairo'), '2026-10-01 13:00:00');
    assert.equal(formatCsvDateTime(null), '');
    assert.equal(formatCsvDateTime('nope'), '');
    assert.equal(csvFilename('schedule-activity-history', new Date('2026-10-01T10:00:00Z'), 'Africa/Cairo'), 'schedule-activity-history-20261001-130000.csv');
    assert.match(csvFilename('bad "name"/x'), /^badnamex-\d{8}-\d{6}\.csv$/);
  });
});
