import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import User from '../src/models/User.js';
import Request from '../src/models/MandatoryCourseRemovalRequest.js';
import router from '../src/routes/mandatoryCourseRemovalRequestRoutes.js';

const objectId = () => new mongoose.Types.ObjectId();
const coordinator = { _id: objectId(), role: 'coordinator' };
const advisor = { _id: objectId(), role: 'advisor' };
const example = {
  _id: objectId(), studentId: '64-00123', studentName: 'Lea Stone', courseCode: 'MATH 203',
  courseName: 'Mathematics II', requestedBy: { user: advisor._id, fullName: 'Alex Moss', email: 'alex.moss@guc.edu.eg' },
  status: 'pending', reasonType: 'first_makeup', reason: 'A first makeup is available.', createdAt: new Date('2028-02-29T23:59:59.999Z'),
};

function directory(t, findRows) {
  t.mock.method(User.collection, 'findOne', async ({ _id }) => [coordinator, advisor].find((user) => user._id.equals(_id)));
  t.mock.method(Request.collection, 'find', (filter, options) => ({ toArray: async () => findRows(filter, options) }));
  t.mock.method(Request.collection, 'aggregate', () => ({ toArray: async () => [{ _id: advisor._id, fullName: 'Alex Moss' }] }));
}

function get(path = '/', query = {}, actor = coordinator) {
  return new Promise((resolve, reject) => {
    const request = { url: path, method: 'GET', query, session: { userId: actor?._id } };
    const response = { statusCode: 200, status(code) { this.statusCode = code; return this; },
      json(body) { resolve({ status: this.statusCode, body }); } };
    router.handle(request, response, (error) => reject(error || new Error('No matching route')));
  });
}

test('65 only coordinators can list removal requests, newest first, with summary fields', async (t) => {
  directory(t, (filter, options) => {
    assert.deepEqual(filter, {});
    assert.deepEqual(options.sort, { createdAt: -1, _id: -1 });
    return [example];
  });
  assert.equal((await get('/', {}, null)).status, 401);
  assert.equal((await get('/', {}, advisor)).status, 403);
  const { status, body } = await get();
  assert.equal(status, 200);
  assert.equal(body.requests[0].id, String(example._id));
  assert.equal(body.requests[0].studentName, 'Lea Stone');
  assert.deepEqual(body.requests[0].requestedBy, { fullName: 'Alex Moss' });
  assert.equal(body.requests[0].reason, undefined);
});

test('66 search uses the four supported snapshot fields and treats punctuation literally', async (t) => {
  directory(t, ({ $or }) => {
    const fields = { studentId: example.studentId, courseCode: example.courseCode,
      'requestedBy.fullName': example.requestedBy.fullName, 'requestedBy.email': example.requestedBy.email };
    assert.deepEqual($or.map((term) => Object.keys(term)[0]), Object.keys(fields));
    return $or.some((term) => Object.entries(term).some(([key, pattern]) => pattern.test(fields[key]))) ? [example] : [];
  });
  for (const search of [' 64-00123 ', 'math 203', 'LEX mos', 'Alex.Moss@GUC.edu.eg']) {
    assert.deepEqual((await get('/', { search })).body.requests.map((row) => row.id), [String(example._id)]);
  }
  for (const search of ['.*', 'AlexXMoss@GUC.edu.eg', 'missing']) {
    assert.deepEqual((await get('/', { search })).body.requests, []);
  }
  assert.equal((await get('/', { search: ['a', 'b'] })).status, 400);
});

test('67 advisor, status and inclusive dates combine through the end of leap day', async (t) => {
  directory(t, ({ $and }) => {
    const [byAdvisor, byStatus, dates] = $and;
    assert.equal(String(byAdvisor['requestedBy.user']), String(advisor._id));
    assert.equal(byStatus.status, 'pending');
    assert.equal(dates.createdAt.$gte.toISOString(), '2028-02-29T00:00:00.000Z');
    assert.equal(dates.createdAt.$lt.toISOString(), '2028-03-01T00:00:00.000Z');
    assert.ok(example.createdAt >= dates.createdAt.$gte && example.createdAt < dates.createdAt.$lt);
    return [example];
  });
  const query = { advisorId: String(advisor._id), status: 'pending', from: '2028-02-29', to: '2028-02-29' };
  assert.equal((await get('/', query)).body.requests.length, 1);
  for (const bad of [{ from: '2027-02-29' }, { from: '2028-03-01' }, { status: 'invalid' }, { advisorId: 'invalid' }]) {
    assert.equal((await get('/', { ...query, ...bad })).status, 400);
  }
});

test('68 opening a filtered row retrieves that request even when another row has the same course code', async (t) => {
  const other = { ...example, _id: objectId(), studentName: 'Sam Rose' };
  directory(t, () => [other]);
  t.mock.method(Request.collection, 'findOne', async ({ _id }) => [example, other].find((row) => row._id.equals(_id)) ?? null);
  const listed = await get('/', { search: 'math', status: 'pending' });
  const selected = await get('/' + listed.body.requests[0].id);
  assert.equal(selected.status, 200);
  assert.equal(selected.body.request.student.fullName, 'Sam Rose');
  assert.equal(selected.body.request.reason, example.reason);
  assert.equal(selected.body.request.requestedBy.email, example.requestedBy.email);
  assert.equal((await get('/' + objectId())).status, 404);
  assert.equal((await get('/' + other._id, {}, advisor)).status, 403);
});
