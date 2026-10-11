import ExcelJS from 'exceljs';
import { planCourseRecords } from './courseImport.js';

export async function planCourseWorkbookImport(buffer, existingCourses) {
  const failure = (message) => ({ courses: [], errors: [{ row: null, code: '', column: '', message }] });
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch {
    return failure('The file is not a readable XLSX workbook.');
  }
  const sheet = workbook.getWorksheet('MET and DMET Curriculum')
    ?? (workbook.worksheets.length === 1 ? workbook.worksheets[0] : null);
  if (!sheet) return failure('Choose a workbook with a MET and DMET Curriculum sheet, or a single course sheet.');
  if (sheet.rowCount > 5000 || sheet.columnCount > 100) return failure('The course sheet is too large.');
  const records = [];
  sheet.eachRow((row, line) => {
    const fields = Array.from({ length: sheet.columnCount }, (_, index) => {
      const cell = row.getCell(index + 1);
      // Read displayed/cached values only; never execute spreadsheet formulas.
      return cell.text;
    });
    if (fields.some((field) => field.trim())) records.push({ line, fields });
  });
  return planCourseRecords(records, existingCourses);
}
