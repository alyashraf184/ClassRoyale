import test from 'node:test';
import assert from 'node:assert/strict';
import { eligibleSwapDestinations } from '../src/services/swapDestinationService.js';
const slot = (type, day) => ({ type, groupNumber: '1', day, startTime: '09:00', endTime: '10:00', room: 'C1' });
const entry = (code) => ({ lectureGroup: '1', tutorialGroup: '1', labGroup: '1', courseOffering: { term: 'term', isPublished: true, course: { code, name: code }, groups: [slot('Lecture', 'Sunday'), slot('Tutorial', 'Monday'), slot('Lab', 'Tuesday')].map((meeting) => ({ ...meeting, startTime: code === 'A' ? '10:00' : '09:00', endTime: code === 'A' ? '11:00' : '10:00' })) } });
const template = (codes = ['B', 'A']) => ({ _id: 'other', term: 'term', isPublished: true, studyGroup: '2', courses: codes.map(entry) });
const schedule = { processedAt: new Date(), term: 'term', templateId: 'own', courses: [{ courseCode: 'A' }, { courseCode: 'B' }] };
test('requirement 34: exact subjects, same term, published complete destinations', () => {
  const result = eligibleSwapDestinations(schedule, [template()]);
  assert.equal(result.length, 1); assert.equal(result[0].courses[0].lab.room, 'C1');
  for (const invalid of [template(['A']), template(['A', 'B', 'C']), template(['A', 'C']), template(['A', 'A']), { ...template(), term: 'other' }, { ...template(), isPublished: false }, { ...template(), _id: 'own' }]) assert.deepEqual(eligibleSwapDestinations(schedule, [invalid]), []);
  const incomplete = template(); incomplete.courses[0].labGroup = null;
  assert.deepEqual(eligibleSwapDestinations(schedule, [incomplete]), []);
  const deleted = template(); deleted.courses[0].courseOffering = null;
  assert.deepEqual(eligibleSwapDestinations(schedule, [deleted]), []);
  const unpublished = template(); unpublished.courses[0].courseOffering.isPublished = false;
  assert.deepEqual(eligibleSwapDestinations(schedule, [unpublished]), []);
  assert.deepEqual(eligibleSwapDestinations({ ...schedule, processedAt: null }, [template()]), []);
});
