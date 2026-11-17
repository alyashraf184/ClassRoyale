import { parseCsv, CsvFormatError } from '../utils/csv.js';
import { validateCourseFields } from './courseValidation.js';
import { curriculumRecords, isCurriculumHeader } from './curriculumImport.js';

export const MAX_IMPORT_ROWS = 1000;

// Canonical CSV column -> course field. Headers are matched ignoring case, spaces and underscores.
export const CSV_COLUMNS = [
  { header: 'code', field: 'code', required: true },
  { header: 'name', field: 'name', required: true },
  { header: 'credit_hours', field: 'creditHours', required: true },
  { header: 'course_type', field: 'type', required: true },
  { header: 'faculty_major', field: 'faculty', required: true },
  { header: 'recommended_semester', field: 'recommendedSemester', required: true },
  { header: 'offering_seasons', field: 'offeringSeasons', required: true },
  { header: 'prerequisites', field: 'prerequisites', required: true },
  // Optional: the programmes that include the course, e.g. "CSEN;DMET". Defaults to faculty_major.
  { header: 'majors', field: 'majors', required: false },
];

const squash = (value) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
const ALIASES = new Map([
  ...CSV_COLUMNS.map((column) => [squash(column.header), column]),
  ['coursecode', CSV_COLUMNS[0]],
  ['coursename', CSV_COLUMNS[1]],
  ['coursetitle', CSV_COLUMNS[1]],
  ['totalhours', CSV_COLUMNS[2]],
  ['type', CSV_COLUMNS[3]],
  ['faculty', CSV_COLUMNS[4]],
  ['semester', CSV_COLUMNS[5]],
  ['season', CSV_COLUMNS[6]],
  ['offeringseason', CSV_COLUMNS[6]],
  ['seasons', CSV_COLUMNS[6]],
  ['programmes', CSV_COLUMNS[8]],
  ['programs', CSV_COLUMNS[8]],
]);

const columnByField = Object.fromEntries(CSV_COLUMNS.map((column) => [column.field, column.header]));

function fileLevelError(message) {
  return { errors: [{ row: null, code: '', column: '', message }], courses: [] };
}

function toCourseBody(fields, columns) {
  const body = {};
  columns.forEach((column, index) => {
    if (!column) return;
    const cell = (fields[index] ?? '').trim();
    if (column.field === 'prerequisites') body.prerequisites = cell ? cell.split(/[;,|]/).map((item) => item.trim()).filter(Boolean) : [];
    else if (column.field === 'type') body.type = cell.toLowerCase();
    else if (column.field === 'faculty') body.faculty = cell.toUpperCase();
    else if (column.field === 'majors') body.majors = cell.split(/[;,|]/).map((item) => item.trim().toUpperCase()).filter(Boolean);
    else if (column.field === 'offeringSeasons') {
      body.offeringSeasons = cell
        .split(/[;,|]/)
        .map((item) => item.trim())
        .filter(Boolean)
        .map((item) => item.charAt(0).toUpperCase() + item.slice(1).toLowerCase());
    }
    else body[column.field] = cell;
  });
  return body;
}

// Validates the whole file against the field rules and the catalogue, without writing anything.
// `existingCourses` is [{ code, recommendedSemester, prerequisites }].
export function planCourseImport(csvText, existingCourses) {
  let records;
  try {
    records = parseCsv(csvText);
  } catch (error) {
    if (error instanceof CsvFormatError) return fileLevelError(`The file is not valid CSV: ${error.message}`);
    throw error;
  }
  return planCourseRecords(records, existingCourses);
}

export function planCourseRecords(inputRecords, existingCourses) {
  const records = inputRecords.some((record) => isCurriculumHeader(record.fields))
    ? curriculumRecords(inputRecords) : inputRecords;
  if (!records.length) return fileLevelError('The file is empty. Add a header row and at least one course.');

  const [headerRecord, ...dataRecords] = records;
  const columns = headerRecord.fields.map((header) => ALIASES.get(squash(header)) ?? null);

  const headerErrors = [];
  headerRecord.fields.forEach((header, index) => {
    if (!columns[index]) headerErrors.push(`Unknown column "${header.trim()}".`);
  });
  const seen = new Set();
  columns.filter(Boolean).forEach((column) => {
    if (seen.has(column.field)) headerErrors.push(`Column "${column.header}" appears more than once.`);
    seen.add(column.field);
  });
  const missing = CSV_COLUMNS.filter((column) => column.required && !seen.has(column.field)).map((column) => column.header);
  if (missing.length) headerErrors.push(`Missing required column(s): ${missing.join(', ')}.`);
  if (headerErrors.length) {
    return { errors: headerErrors.map((message) => ({ row: headerRecord.line, code: '', column: '', message })), courses: [] };
  }

  if (!dataRecords.length) return fileLevelError('The file has a header row but no courses.');
  if (dataRecords.length > MAX_IMPORT_ROWS) return fileLevelError(`A file can contain at most ${MAX_IMPORT_ROWS} courses.`);

  const errors = [];
  const rows = [];
  const firstRowByCode = new Map();

  for (const record of dataRecords) {
    const rowErrors = [];
    if (record.fields.length > columns.length && record.fields.slice(columns.length).some((cell) => cell.trim())) {
      rowErrors.push({ column: '', message: `This row has more values than the ${columns.length} header columns.` });
    }
    const { fieldErrors, value } = validateCourseFields(toCourseBody(record.fields, columns));
    for (const [field, message] of Object.entries(fieldErrors)) {
      rowErrors.push({ column: columnByField[field] ?? field, message });
    }
    if (value.code && !fieldErrors.code) {
      const firstRow = firstRowByCode.get(value.code);
      if (firstRow) rowErrors.push({ column: 'code', message: `Duplicate of ${value.code} on row ${firstRow} of this file.` });
      else firstRowByCode.set(value.code, record.line);
    }

    for (const rowError of rowErrors) {
      errors.push({ row: record.line, code: value.code ?? '', ...rowError });
    }
    if (!rowErrors.length) rows.push({ line: record.line, value });
  }

  // Cross-row checks use the catalogue as it will look after the import: file rows win over existing ones.
  const merged = new Map(existingCourses.map((course) => [course.code, {
    semester: course.recommendedSemester,
    prerequisites: course.prerequisites,
  }]));
  const fileCodes = new Set(rows.map((row) => row.value.code));
  for (const { value } of rows) {
    merged.set(value.code, { semester: value.recommendedSemester, prerequisites: value.prerequisites });
  }

  for (const { line, value } of rows) {
    for (const prerequisite of value.prerequisites) {
      const found = merged.get(prerequisite);
      if (prerequisite === value.code) {
        errors.push({ row: line, code: value.code, column: 'prerequisites', message: 'A course cannot be its own prerequisite.' });
      } else if (!found) {
        errors.push({
          row: line, code: value.code, column: 'prerequisites',
          message: `Prerequisite ${prerequisite} is neither in this file nor in the catalogue.`,
        });
      } else if (found.semester >= value.recommendedSemester) {
        errors.push({
          row: line, code: value.code, column: 'prerequisites',
          message: `Prerequisite ${prerequisite} (semester ${found.semester}) must be in an earlier semester than ${value.code} (semester ${value.recommendedSemester}).`,
        });
      }
    }
  }

  // Existing courses that are not in the file but depend on a course the file changes.
  for (const course of existingCourses) {
    if (fileCodes.has(course.code)) continue;
    for (const prerequisite of course.prerequisites) {
      const changed = fileCodes.has(prerequisite) ? merged.get(prerequisite) : null;
      if (changed && changed.semester >= course.recommendedSemester) {
        errors.push({
          row: null, code: course.code, column: 'recommended_semester',
          message: `Existing course ${course.code} (semester ${course.recommendedSemester}) requires ${prerequisite}, which this file places in semester ${changed.semester}.`,
        });
      }
    }
  }

  errors.sort((a, b) => (a.row ?? Infinity) - (b.row ?? Infinity));
  return { errors, courses: errors.length ? [] : rows.map((row) => row.value) };
}
