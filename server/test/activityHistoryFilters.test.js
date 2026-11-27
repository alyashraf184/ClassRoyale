import assert from 'node:assert/strict';
import test from 'node:test';
import { ActivityHistoryError, buildActivityHistoryQuery } from '../src/services/activityHistoryQuery.js';
import { withoutPaging } from '../src/utils/p7Helpers.js';

// Requirement 124: filter the schedule activity history by action type and date range; the
// export (requirement 126) builds its query from the same parameters.
test('requirement 124: action and inclusive Cairo date-range filters', () => {
  const { filter } = buildActivityHistoryQuery({ action: 'Reopened', dateFrom: '2026-11-01', dateTo: '2026-11-27' });
  assert.deepEqual(filter.$and[0], { action: { $in: ['Reopened'] } });
  // Cairo is UTC+2 in November: the range runs from local midnight on the 1st to local midnight after the 27th.
  assert.equal(filter.$and[1].createdAt.$gte.toISOString(), '2026-10-31T22:00:00.000Z');
  assert.equal(filter.$and[1].createdAt.$lt.toISOString(), '2026-11-27T22:00:00.000Z');

  const both = buildActivityHistoryQuery({ action: ['Processed', 'Reopened'], q: '64-12345', field: 'studentId' }).filter;
  assert.deepEqual(both.$and, [{ studentId: '64-12345' }, { action: { $in: ['Processed', 'Reopened'] } }]);

  // Only one side of the range is fine.
  assert.deepEqual(Object.keys(buildActivityHistoryQuery({ dateFrom: '2026-11-01' }).filter.$and[0].createdAt), ['$gte']);
  assert.deepEqual(buildActivityHistoryQuery({}).filter, {});

  for (const params of [{ action: 'Deleted' }, { dateFrom: '2026-02-30' }, { dateTo: '27/11/2026' },
    { dateFrom: '2026-11-30', dateTo: '2026-11-01' }]) {
    assert.throws(() => buildActivityHistoryQuery(params), ActivityHistoryError);
  }

  // The export drops only paging, so it keeps every filter the list used.
  const listed = buildActivityHistoryQuery({ action: 'Processed', dateFrom: '2026-11-01', page: '3', limit: '20' });
  const exported = buildActivityHistoryQuery(withoutPaging({ action: 'Processed', dateFrom: '2026-11-01', page: '3', limit: '20' }));
  assert.deepEqual(exported.filter, listed.filter);
});
