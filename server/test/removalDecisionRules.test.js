import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import Request from '../src/models/MandatoryCourseRemovalRequest.js';
import Removal from '../src/models/MandatoryCourseRemoval.js';
import AdvisingRequest from '../src/models/AdvisingRequest.js';
import ScheduleDraft from '../src/models/ScheduleDraft.js';
import User from '../src/models/User.js';
import { decideMandatoryCourseRemovalRequest } from '../src/services/mandatoryCourseRemovalRequestService.js';

for (const decision of ['approve', 'reject']) {
  test('69 ' + decision + ' records the note and updates only the appropriate drafts', async (t) => {
    const id = () => new mongoose.Types.ObjectId();
    const student = id(), course = id(), coordinator = id(), draft = id();
    const row = { _id: id(), status: 'pending', student, course, courseCode: 'PHYS 202', reason: 'First makeup',
      async save() {} };
    const actor = { _id: coordinator, fullName: 'Test Coordinator', role: 'coordinator' };
    t.mock.method(mongoose.connection, 'transaction', async (fn) => fn(null));
    t.mock.method(Request, 'findById', () => ({ session: async () => row }));
    t.mock.method(User, 'findOne', () => ({ select() { return this; }, session: async () => actor }));
    const approved = t.mock.method(Removal, 'create', async ([record]) => assert.equal(record.sourceId, row._id));
    const open = t.mock.method(ScheduleDraft, 'find', (filter) => {
      assert.equal(filter.finalizedAt, null);
      assert.equal(filter.student, student);
      return { session: async () => [{ _id: draft, courses: [{ course }] }] };
    });
    const write = t.mock.method(ScheduleDraft, 'updateOne', async (filter, update) => {
      assert.equal(filter.finalizedAt, null);
      assert.deepEqual(update.$pull, { courses: { course }, requiredCourses: course });
      return { matchedCount: 1 };
    });
    t.mock.method(AdvisingRequest, 'updateOne', async (filter, update) => {
      assert.equal(filter.sourceId, row._id);
      assert.equal(update.$set.status, row.status);
    });
    const result = await decideMandatoryCourseRemovalRequest(row._id, coordinator, { decision, responseNote: '  Review complete.  ' });
    const expected = decision === 'approve' ? 1 : 0;
    assert.equal(result.updatedDraftCount, expected);
    assert.equal(row.status, expected ? 'approved' : 'rejected');
    assert.equal(row.responseNote, 'Review complete.');
    for (const spy of [approved, open, write]) assert.equal(spy.mock.callCount(), expected);
    await assert.rejects(decideMandatoryCourseRemovalRequest(row._id, coordinator, { decision, responseNote: 'Retry decision.' }), { status: 409 });
  });
}
