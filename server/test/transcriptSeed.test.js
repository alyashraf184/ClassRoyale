import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import AcademicRecord from '../src/models/AcademicRecord.js';
import { ensureTranscriptResult } from '../src/scripts/testData/transcriptResult.js';

test('55 seeds a valid graded makeup and preserves results on rerun', async (t) => {
  const identity = { student: new mongoose.Types.ObjectId(), course: new mongoose.Types.ObjectId(),
    termName: 'Winter 2025', examPeriod: 'second_makeup', status: 'completed' };
  const snapshot = { courseCode: 'MATH 101', courseName: 'Math I', creditHours: 4, grade: 3 };
  let writes = 0;
  t.mock.method(AcademicRecord.collection, 'updateOne', async (filter, update) => {
    assert.deepEqual(filter, identity);
    assert.deepEqual(Object.keys(update), ['$setOnInsert']);
    assert.equal(update.$setOnInsert.grade, 3);
    assert.ok(update.$setOnInsert.createdAt instanceof Date);
    writes += 1;
    return { acknowledged: true, matchedCount: writes - 1, upsertedCount: Number(writes === 1) };
  });
  assert.equal(await ensureTranscriptResult(identity, snapshot), 1);
  assert.equal(await ensureTranscriptResult(identity, snapshot), 0);
  await assert.rejects(ensureTranscriptResult({ ...identity, status: 'current' }, snapshot), /Only a completed course/);
  assert.equal(writes, 2);
});
