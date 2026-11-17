import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import express from 'express';
import User from '../src/models/User.js';
import Course from '../src/models/Course.js';
import courseRoutes from '../src/routes/courseRoutes.js';
import { planCourseImport } from '../src/validation/courseImport.js';
import { planCourseWorkbookImport } from '../src/validation/courseWorkbookImport.js';

const header = ['Course Code', '', 'Course Title', 'Lecture Hours', 'Tutorial Hours', 'Lab Hours',
  'Total Hours', 'Prerequisite 1', 'Prerequisite 2', 'Prerequisite 3'];
const curriculum = [
  ['Note that 2 hours = 1 lecture or 1 tutorial or 1 lab.'],
  ['1st Semester'], header,
  ['PHYS', '101', 'Physics', '3', '2', '0', '5', 'X', 'X', 'X'],
  ['EDPT', '201', 'Production Technology', '1', '2', '0', '3', 'X', 'X', 'X'],
  ['2nd Semester'], [...header.slice(0, 2), 'Course', ...header.slice(3)],
  ['PHYS', '202', 'Physics II', '3', '2', '0', '5', 'PHYS 101', 'X', 'X'],
  ['For DMET Major:'],
  ['DMET', '202', 'Media', '3', '2', '0', '5', 'PHYS 101', 'X', 'X'],
  ['English courses (usually assigned from semesters 1-4)'],
  ['AS', '102', 'English', '2 Hours'],
];
const csv = (rows) => rows.map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(',')).join('\n');

test('reference curriculum CSV handles sections, split codes, X, language hours and odd totals', () => {
  const result = planCourseImport(csv(curriculum), []);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.courses.map((course) => course.creditHours), [5, 3, 5, 5, 2]);
  assert.equal(result.courses[2].recommendedSemester, 2);
  assert.deepEqual(result.courses[2].prerequisites, ['PHYS 101']);
  assert.deepEqual(result.courses[2].offeringSeasons, ['Spring']);
  assert.equal(result.courses[3].faculty, 'DMET');
  assert.equal(result.courses[4].type, 'huma');
});

test('XLSX selects the curriculum among unrelated requirements sheets and preserves row numbers', async () => {
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet('Functional Requirements').addRow(['128', 'not a course']);
  const sheet = workbook.addWorksheet('MET and DMET Curriculum');
  sheet.addRows(curriculum);
  const result = await planCourseWorkbookImport(await workbook.xlsx.writeBuffer(), []);
  assert.deepEqual(result.errors, []);
  assert.equal(result.courses.length, 5);
  sheet.getCell('G4').value = 0;
  const invalid = await planCourseWorkbookImport(await workbook.xlsx.writeBuffer(), []);
  assert.equal(invalid.courses.length, 0);
  assert.ok(invalid.errors.some((error) => error.row === 4 && error.column === 'credit_hours'));
});

test('flat CSV remains supported and odd credits retain existing validation boundaries', () => {
  const header = 'code,name,credit_hours,course_type,faculty_major,recommended_semester,offering_seasons,prerequisites';
  for (const hours of [3, 5, 7, 9, 11]) {
    assert.deepEqual(planCourseImport(`${header}\nPHYS 101,Physics,${hours},core,CSEN,1,Winter,`, []).errors, []);
  }
  for (const hours of [0, 1, 13, 3.5]) {
    const result = planCourseImport(`${header}\nPHYS 101,Physics,${hours},core,CSEN,1,Winter,`, []);
    assert.equal(result.courses.length, 0);
    assert.equal(result.errors[0].column, 'credit_hours');
  }
  assert.match(planCourseImport(`${header}\nPHYS 101,Physics,5,core,CSEN,1,Winter,BOGUS 101`, []).errors[0].message, /neither/);
});

test('curriculum duplicates and placeholder codes prevent all writes', () => {
  const duplicate = planCourseImport(csv([...curriculum, ['PHYS', '101', 'Physics', '3', '2', '0', '5']]), []);
  assert.equal(duplicate.courses.length, 0);
  assert.ok(duplicate.errors.some((error) => /Duplicate/.test(error.message)));
  const placeholder = planCourseImport(csv([...curriculum, ['CSEN/ DMET', 'xxxx', 'Elective I', '4 Hours']]), []);
  assert.equal(placeholder.courses.length, 0);
  assert.ok(placeholder.errors.some((error) => error.column === 'code'));
});

test('invalid XLSX and ambiguous workbooks return file errors', async () => {
  assert.ok((await planCourseWorkbookImport(Buffer.from('broken'), [])).errors.length);
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet('One');
  workbook.addWorksheet('Two');
  assert.ok((await planCourseWorkbookImport(await workbook.xlsx.writeBuffer(), [])).errors.length);
});

test('HTTP import accepts both content types, upserts odd credits and blocks invalid files and roles', async (t) => {
  let role = 'administrator';
  t.mock.method(User, 'findOne', () => ({ select: async () => ({ _id: 'admin', role }) }));
  t.mock.method(Course, 'find', () => ({ select: () => ({ lean: async () => [] }) }));
  const writes = t.mock.method(Course, 'bulkWrite', async () => ({}));
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.session = { userId: 'admin' }; next(); });
  app.use('/api/courses', courseRoutes);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  const url = `http://127.0.0.1:${server.address().port}/api/courses/import`;
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet('MET and DMET Curriculum').addRows(curriculum);
  const body = Buffer.from(await workbook.xlsx.writeBuffer());
  const xlsxType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const excel = await fetch(url, { method: 'POST', headers: { 'Content-Type': xlsxType }, body });
  assert.equal(excel.status, 200);
  assert.deepEqual(await excel.json(), { imported: 5, created: 5, updated: 0 });
  assert.equal(writes.mock.calls[0].arguments[0][0].updateOne.update.$set.creditHours, 5);
  const text = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/csv' }, body: csv(curriculum) });
  assert.equal(text.status, 200);
  const invalid = await fetch(url, { method: 'POST', headers: { 'Content-Type': xlsxType }, body: 'broken' });
  assert.equal(invalid.status, 400);
  assert.equal(writes.mock.calls.length, 2);
  role = 'normal_student';
  const forbidden = await fetch(url, { method: 'POST', headers: { 'Content-Type': xlsxType }, body });
  assert.equal(forbidden.status, 403);
  assert.equal(writes.mock.calls.length, 2);
});

test('curriculum rows record the owning department and the programmes that include each course', () => {
  const rows = [
    ['5th Semester'], header,
    ['CSEN', '501', 'Data Base I', '2', '2', '2', '6', 'X', 'X', 'X'],
    ['DMET', '501', 'Introduction to Media Engineering', '2', '2', '0', '4', 'X', 'X', 'X'],
    ['For DMET Major:'],
    ['DMET', '502', 'Computer Graphics', '2', '2', '2', '6', 'X', 'X', 'X'],
    ['7th Semester'], header,
    ['For CSEN Major:'],
    ['DMET', '502', 'Computer Graphics', '2', '2', '2', '6', 'X', 'X', 'X'],
    ['CSEN', '702', 'Microprocessors', '3', '2', '0', '5', 'X', 'X', 'X'],
  ];
  const result = planCourseImport(csv(rows), []);
  assert.deepEqual(result.errors, []);
  const byCode = Object.fromEntries(result.courses.map((course) => [course.code, course]));
  assert.deepEqual(Object.keys(byCode), ['CSEN 501', 'DMET 501', 'DMET 502', 'CSEN 702']);
  assert.deepEqual([byCode['CSEN 501'].faculty, byCode['CSEN 501'].majors], ['CSEN', ['CSEN', 'DMET']]);
  assert.deepEqual([byCode['DMET 501'].faculty, byCode['DMET 501'].majors], ['DMET', ['CSEN', 'DMET']]);
  // Listed for DMET in semester 5 and again for CSEN in semester 7: one course, both programmes, first semester.
  assert.deepEqual([byCode['DMET 502'].faculty, byCode['DMET 502'].majors, byCode['DMET 502'].recommendedSemester], ['DMET', ['CSEN', 'DMET'], 5]);
  assert.deepEqual([byCode['CSEN 702'].faculty, byCode['CSEN 702'].majors], ['CSEN', ['CSEN']]);
});

test('flat CSV majors column is optional and defaults to the faculty', () => {
  const header = 'code,name,credit_hours,course_type,faculty_major,recommended_semester,offering_seasons,prerequisites';
  const without = planCourseImport(`${header}\nDMET 901,Computer Vision,4,core,DMET,9,Winter,`, []);
  assert.deepEqual(without.errors, []);
  assert.deepEqual(without.courses[0].majors, ['DMET']);
  const withMajors = planCourseImport(`${header},majors\nCSEN 102,Intro,6,core,CSEN,1,Winter,,dmet;CSEN`, []);
  assert.deepEqual(withMajors.errors, []);
  assert.deepEqual(withMajors.courses[0].majors, ['CSEN', 'DMET']);
  const invalid = planCourseImport(`${header},majors\nCSEN 102,Intro,6,core,CSEN,1,Winter,,MET`, []);
  assert.equal(invalid.courses.length, 0);
  assert.equal(invalid.errors[0].column, 'majors');
});
