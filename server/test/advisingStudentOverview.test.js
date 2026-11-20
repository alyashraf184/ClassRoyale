import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateBachelorProjectEligibility,
  calculateCreditHourAllowance,
} from '../src/services/advisingStudentOverview.js';

const courses = [
  { _id: 'c1', code: 'CSEN 102', name: 'Introduction to Computer Science', faculty: 'CSEN', recommendedSemester: 1 },
  { _id: 'c2', code: 'MATH 203', name: 'Mathematics I', faculty: 'CSEN', recommendedSemester: 2 },
  { _id: 'c3', code: 'CSEN 301', name: 'Data Structures', faculty: 'CSEN', recommendedSemester: 3 },
  { _id: 'as', code: 'AS 102', name: 'English for Academic Purposes', faculty: 'DMET', recommendedSemester: 1 },
  { _id: 'rpw', code: 'RPW 401', name: 'Research Paper Writing', faculty: 'DMET', recommendedSemester: 1 },
];

const allPassed = courses.map((course) => ({
  course: course._id, courseCode: course.code, status: 'completed', grade: 2,
}));

test('requirement 59 credit-hour allowances use semester bands and the probation reduction', () => {
  for (const [semester, standardHours] of [
    ['Semester 3', 34], ['Semester 4', 34], ['Semester 5', 30], ['Semester 6', 30],
    ['Semester 7', 28], ['Semester 8', 24], ['Semester 10', 24],
  ]) {
    assert.equal(calculateCreditHourAllowance(semester, 3.69).standardHours, standardHours);
    assert.equal(calculateCreditHourAllowance(semester, 3.69).allowedHours, standardHours);
  }
  assert.deepEqual(calculateCreditHourAllowance('Semester 3', 3.7), {
    standardHours: 34, allowedHours: 26, gpa: 3.7, isProbation: true, canReceiveIncrease: false,
  });
  assert.equal(calculateCreditHourAllowance('Semester 5', 3.7).allowedHours, 23);
  assert.equal(calculateCreditHourAllowance('Semester 7', 3.7).allowedHours, 21);
  assert.equal(calculateCreditHourAllowance('Semester 8', 3.7).allowedHours, 18);
  assert.equal(calculateCreditHourAllowance('Semester 2', 2.5).standardHours, null);
  assert.equal(calculateCreditHourAllowance('Semester 5', null).allowedHours, null);
});

test('requirement 59 bachelor-project eligibility allows at most two failed lower-semester courses', () => {
  const result = calculateBachelorProjectEligibility({
    major: 'CSEN',
    courses,
    records: allPassed.map((record, index) => index < 2 ? { ...record, grade: 5 } : record),
  });
  assert.equal(result.eligible, true);
  assert.deepEqual(result.failedCourseCodes, ['CSEN 102', 'MATH 203']);
  assert.deepEqual(result.missingEnglishCourseCodes, []);

  const threeFailures = calculateBachelorProjectEligibility({
    major: 'CSEN',
    courses,
    records: allPassed.map((record, index) => index < 3 ? { ...record, grade: 5 } : record),
  });
  assert.equal(threeFailures.eligible, false);
  assert.match(threeFailures.reason, /more than two/i);
});

test('requirement 59 requires English and RPW passes and does not treat unattempted courses as failures', () => {
  const failedRpw = calculateBachelorProjectEligibility({
    major: 'CSEN',
    courses,
    records: allPassed.map((record) => record.course === 'rpw' ? { ...record, grade: 5 } : record),
  });
  assert.equal(failedRpw.eligible, false);
  assert.deepEqual(failedRpw.missingEnglishCourseCodes, ['RPW 401']);

  const missingCourse = calculateBachelorProjectEligibility({
    major: 'CSEN',
    courses,
    records: allPassed.filter((record) => record.course !== 'c2'),
  });
  assert.equal(missingCourse.eligible, false);
  assert.deepEqual(missingCourse.incompleteCourseCodes, ['MATH 203']);

  const unattendedCourse = calculateBachelorProjectEligibility({
    major: 'CSEN',
    courses,
    records: [...allPassed.filter((record) => record.course !== 'c2'), {
      course: 'c2', courseCode: 'MATH 203', status: 'unattended',
    }],
  });
  assert.equal(unattendedCourse.eligible, false);
  assert.deepEqual(unattendedCourse.incompleteCourseCodes, ['MATH 203']);
});

test('requirement 59 reports eligibility as unavailable without a major or required curriculum', () => {
  assert.equal(calculateBachelorProjectEligibility({ major: null, courses, records: allPassed }).eligible, null);
  const noProjectCurriculum = calculateBachelorProjectEligibility({
    major: 'CSEN',
    courses: courses.filter((course) => course.code !== 'RPW 401'),
    records: allPassed,
  });
  assert.equal(noProjectCurriculum.eligible, null);
});

test('requirement 59 bachelor eligibility counts shared courses in every programme that lists them', () => {
  const programmeCourses = [
    { _id: 's1', code: 'CSEN 102', name: 'Introduction to Computer Science', faculty: 'CSEN', majors: ['CSEN', 'DMET'], recommendedSemester: 1 },
    { _id: 'd1', code: 'DMET 501', name: 'Introduction to Media Engineering', faculty: 'DMET', majors: ['CSEN', 'DMET'], recommendedSemester: 5 },
    { _id: 'c1', code: 'CSEN 502', name: 'Theory of Computation', faculty: 'CSEN', majors: ['CSEN'], recommendedSemester: 5 },
    { _id: 'as', code: 'AS 102', name: 'English for Academic Purposes', faculty: 'CSEN', majors: ['CSEN', 'DMET'], recommendedSemester: 1 },
    { _id: 'rpw', code: 'RPW 401', name: 'Research Paper Writing', faculty: 'CSEN', majors: ['CSEN', 'DMET'], recommendedSemester: 1 },
  ];
  const passed = (...ids) => ids.map((id) => ({ course: id, courseCode: programmeCourses.find((course) => course._id === id).code, status: 'completed', grade: 2 }));

  // The shared CSEN-faculty course is part of the DMET programme, so a DMET student without it is incomplete.
  const dmetMissingShared = calculateBachelorProjectEligibility({ major: 'DMET', courses: programmeCourses, records: passed('d1', 'as', 'rpw') });
  assert.equal(dmetMissingShared.eligible, false);
  assert.deepEqual(dmetMissingShared.incompleteCourseCodes, ['CSEN 102']);

  // A CSEN-only course is not part of the DMET programme.
  const dmet = calculateBachelorProjectEligibility({ major: 'DMET', courses: programmeCourses, records: passed('s1', 'd1', 'as', 'rpw') });
  assert.equal(dmet.eligible, true);

  const csen = calculateBachelorProjectEligibility({ major: 'csen', courses: programmeCourses, records: passed('s1', 'd1', 'as', 'rpw') });
  assert.deepEqual(csen.incompleteCourseCodes, ['CSEN 502']);
});

test('59 one failed course remains eligible during a retake after passing English and RPW', () => {
  const records = allPassed.map((record, index) => index === 0 ? { ...record, grade: 5 } : record);
  records.push({ course: 'c1', status: 'current' });
  assert.equal(calculateBachelorProjectEligibility({ major: 'CSEN', courses, records }).eligible, true);
});

test('59 accepts stored semester numbers and identifies RPW by its catalogue title', () => {
  assert.equal(calculateCreditHourAllowance('5', 3.7).allowedHours, 23);
  const renamed = courses.map((course) => course._id === 'rpw' ? { ...course, code: 'LANG 401' } : course);
  assert.equal(calculateBachelorProjectEligibility({ major: 'CSEN', courses: renamed, records: allPassed }).eligible, true);
});
