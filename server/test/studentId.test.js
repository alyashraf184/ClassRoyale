import assert from 'node:assert/strict';
import test from 'node:test';
import User from '../src/models/User.js';
import { isValidStudentId, STUDENT_ID_PREFIXES } from '../src/utils/studentId.js';

test('student ID prefixes are spaced by three from 01 through 70', () => {
  assert.equal(STUDENT_ID_PREFIXES.length, 24);
  assert.equal(STUDENT_ID_PREFIXES[0], '01');
  assert.equal(STUDENT_ID_PREFIXES.at(-1), '70');
  assert.ok(STUDENT_ID_PREFIXES.every((prefix, index, prefixes) => (
    index === 0 || Number(prefix) - Number(prefixes[index - 1]) === 3
  )));
});

test('student IDs accept only valid cohort prefixes and 4- or 5-digit suffixes', async () => {
  for (const studentId of ['01-0001', '04-12345', '55-9876', '58-12345', '61-0000', '70-99999']) {
    assert.equal(isValidStudentId(studentId), true, studentId);
    await new User({
      fullName: 'Test Student',
      email: `student-${studentId}@student.guc.edu.eg`,
      passwordHash: 'private',
      role: 'normal_student',
      studentProfile: { studentId },
    }).validate();
  }

  for (const studentId of ['00-0001', '02-1234', '71-1234', '55-123', '58-123456', 'A1-1234', '55-12a4']) {
    assert.equal(isValidStudentId(studentId), false, studentId);
    await assert.rejects(
      new User({
        fullName: 'Test Student',
        email: `student-${studentId}@student.guc.edu.eg`,
        passwordHash: 'private',
        role: 'normal_student',
        studentProfile: { studentId },
      }).validate(),
      /Student ID must use a valid cohort prefix/,
    );
  }
});
