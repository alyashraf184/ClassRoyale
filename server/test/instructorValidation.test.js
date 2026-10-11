import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import mongoose from 'mongoose';
import { connectToTestDatabase, dropTestDatabase } from './mongoTestDatabase.js';
import AdvisorMembership from '../src/models/AdvisorMembership.js';
import User from '../src/models/User.js';
import { validateInstructorEmails } from '../src/validation/instructorValidation.js';

test('course offering instructors must be active TA or Advisor accounts', async () => {
  const databaseName = `bt_${randomUUID().replaceAll('-', '')}`;
  try {
    await connectToTestDatabase(databaseName);
    await Promise.all([User.init(), AdvisorMembership.init()]);

    const [ta, advisor, inactiveTa, student, unrosteredAdvisor] = await User.create([
      { fullName: 'TA', email: 'ta@guc.edu.eg', passwordHash: 'test', role: 'teaching_assistant' },
      { fullName: 'Advisor', email: 'advisor@guc.edu.eg', passwordHash: 'test', role: 'advisor' },
      { fullName: 'Inactive TA', email: 'inactive@guc.edu.eg', passwordHash: 'test', role: 'teaching_assistant', isActive: false },
      { fullName: 'Student', email: 'student@guc.edu.eg', passwordHash: 'test', role: 'normal_student' },
      { fullName: 'Unrostered Advisor', email: 'unrostered@guc.edu.eg', passwordHash: 'test', role: 'advisor' },
    ]);
    await AdvisorMembership.create([
      { advisor: advisor._id, status: 'active' },
    ]);

    const valid = await validateInstructorEmails([' TA@guc.edu.eg ', advisor.email]);
    assert.deepEqual(valid.fieldErrors, {});
    assert.deepEqual(valid.instructors, [ta.email, advisor.email]);

    for (const address of [unrosteredAdvisor.email, inactiveTa.email, student.email, 'unknown@guc.edu.eg']) {
      const result = await validateInstructorEmails([address]);
      assert.match(result.fieldErrors.instructors, /not active Teaching Assistant or Advisor/);
    }

    assert.match((await validateInstructorEmails(['not-an-email'])).fieldErrors.instructors, /valid GUC staff email/);
    assert.match((await validateInstructorEmails([ta.email, ta.email])).fieldErrors.instructors, /only be listed once/);
    assert.match((await validateInstructorEmails([])).fieldErrors.instructors, /at least one/);
  } finally {
    await mongoose.disconnect();
    await dropTestDatabase(databaseName);
  }
});
