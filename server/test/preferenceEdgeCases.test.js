import test from 'node:test';
import assert from 'node:assert/strict';
import Term from '../src/models/Term.js';
import CourseOffering from '../src/models/CourseOffering.js';
import SchedulingPreference from '../src/models/SchedulingPreference.js';
import User from '../src/models/User.js';
import { createSchedulingPreferenceRouter } from '../src/routes/schedulingPreferenceRoutes.js';
import { selectPreferenceTermId } from '../../client/src/preferences/preferenceTermSelection.js';

test('requirement 58: draft context overrides historical preferences and follows term changes', () => {
  const terms = [{ id: 'old', hasPreferences: true, updatedAt: '2026-10-01' }, { id: 'latest', hasPreferences: true, updatedAt: '2026-10-09' }, { id: 'open', isOpen: true }];
  assert.equal(selectPreferenceTermId(terms, 'draft-a', 'old'), 'draft-a');
  assert.equal(selectPreferenceTermId(terms, 'draft-b', 'old'), 'draft-b');
  assert.equal(selectPreferenceTermId([], 'ended-draft', ''), 'ended-draft');
  assert.equal(selectPreferenceTermId(terms, '', ''), 'latest');
  assert.equal(selectPreferenceTermId(terms, '', 'old'), 'old');
  assert.equal(selectPreferenceTermId([{ id: 'open', isOpen: true }], '', ''), 'open');
  assert.equal(selectPreferenceTermId([], '', ''), '');
});

test('requirement 57: validation crossing Cairo midnight cannot save late', async () => {
  const id = '507f1f77bcf86cd799439011';
  const original = { term: Term.findById, offerings: CourseOffering.find, save: SchedulingPreference.findOneAndUpdate, user: User.findById };
  let clock = new Date('2026-10-20T20:59:59Z');
  let crossing = false, writes = 0;
  const query = (value, before = () => {}) => ({ select() { return this; }, populate() { return this; }, lean: async () => { before(); return value; } });
  Term.findById = () => query({ _id: id, advisingDeadline: new Date('2026-10-20'), termEnd: new Date('2027-01-31') });
  User.findById = () => query({ studentProfile: { processedSchedule: { term: { _id: id } } } });
  CourseOffering.find = () => query([{ _id: id, course: { code: 'CS1', name: 'Computing' }, groups: [{ type: 'Lecture', groupNumber: 'L1' }] }], () => { if (crossing) clock = new Date('2026-10-20T21:00:00Z'); });
  SchedulingPreference.findOneAndUpdate = (filter, update) => {
    writes++; assert.equal(filter.student, id);
    return query({ items: update.$set.items, note: '', version: 1, submittedAt: update.$setOnInsert.submittedAt });
  };
  const router = createSchedulingPreferenceRouter({ now: () => clock });
  const handler = router.stack.find((layer) => layer.route?.methods.put).route.stack[0].handle;
  const request = { authenticatedUserId: id, params: { termId: id }, body: { expectedVersion: 0, items: [{ type: 'preferred_group', rank: 1, courseOffering: id, groupType: 'Lecture', groupNumber: 'L1' }] } };
  const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
  try {
    const onTime = response(); await handler(request, onTime); assert.equal(onTime.statusCode, 200); assert.equal(writes, 1);
    crossing = true;
    const late = response(); await handler(request, late); assert.equal(late.statusCode, 409); assert.match(late.body.error, /deadline/); assert.equal(writes, 1);
  } finally {
    Term.findById = original.term; CourseOffering.find = original.offerings; SchedulingPreference.findOneAndUpdate = original.save; User.findById = original.user;
  }
});
