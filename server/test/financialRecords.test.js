import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import session from 'express-session';
import mongoose from 'mongoose';
import { connectP7TestDatabase, dropP7TestDatabase, newP7TestDatabaseName } from './p7TestDatabase.js';
import User from '../src/models/User.js';
import AdvisorMembership from '../src/models/AdvisorMembership.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import financialRecordRouter, { EXPORT_RATE_LIMIT, financialExportRateLimitStore } from '../src/routes/financialRecordRoutes.js';
import {
  applyStudentIds, buildFinancialRecordQuery, DEFAULT_FINANCIAL_RECORD_PAGE_SIZE, FINANCIAL_RECORD_STATUS_VALUES, FinancialRecordError, MAX_FINANCIAL_RECORD_PAGE_SIZE,
  MAX_FINANCIAL_RECORD_SEARCH_LENGTH,
} from '../src/services/financialRecordQuery.js';
import { readFinancialRecordId } from '../src/services/financialRecordQuery.js';
import {
  buildFinancialRecordCountPipelines, buildFinancialRecordDetailPipeline, buildFinancialRecordPipeline, FINANCIAL_RECORD_EXPORT_COLUMNS, MAX_FINANCIAL_RECORD_EXPORT_ROWS,
  toFinancialRecordDetailsDto, toFinancialRecordDto,
} from '../src/services/financialRecordService.js';
import { formatCsvDateTime, toCsv } from '../src/utils/csvExport.js';
import { FINANCIAL_RECORD_REQUEST_SOURCE, FINANCIAL_RECORD_SOURCES, P6_COLLECTIONS, SETTLEMENT_OPTIONS } from '../src/services/financialRecordSources.js';
import {
  findMissingFinancialRecordSources, LIST_SOURCE_COLLECTIONS, resetFinancialRecordSourceCheck, SOURCE_CHECK_TTL_MS,
} from '../src/services/financialRecordSourceCheck.js';

const id = () => new mongoose.Types.ObjectId();
const invalid = (fn) => assert.throws(fn, (error) => error instanceof FinancialRecordError && error.code === 'INVALID_INPUT');

// These need no database.
test('requirement 98: the financial-record query is built from request parameters', async (t) => {
  await t.test('defaults to the first page, newest first, every source and no filter', () => {
    const query = buildFinancialRecordQuery();
    assert.deepEqual(query.sources.map((part) => part.source.key), FINANCIAL_RECORD_SOURCES.map((source) => source.key));
    for (const part of query.sources) {
      assert.deepEqual(part.rawMatch, {});
      assert.ok(!('studentSearch' in part));
    }
    assert.equal(query.studentSearchPattern, null);
    assert.deepEqual(query.filters, { q: '', field: 'any', dateFrom: '', dateTo: '', settlementOption: '', status: '' });
    assert.deepEqual(query.sort, { relevantDate: -1, _id: -1 });
    assert.deepEqual([query.page, query.limit, query.skip], [1, DEFAULT_FINANCIAL_RECORD_PAGE_SIZE, 0]);
  });

  await t.test('pages and limits are applied, and the limit is capped', () => {
    const query = buildFinancialRecordQuery({ page: '3', limit: '10' });
    assert.equal(query.page, 3);
    assert.equal(query.limit, 10);
    assert.equal(query.skip, 20);
    assert.equal(buildFinancialRecordQuery({ limit: '5000' }).limit, MAX_FINANCIAL_RECORD_PAGE_SIZE);
  });

  await t.test('page and limit must be one positive whole number', () => {
    for (const value of ['0', '-1', '1.5', 'abc', '', ' 2', '01', ['1', '2'], { $gt: 1 }]) {
      invalid(() => buildFinancialRecordQuery({ page: value }));
      invalid(() => buildFinancialRecordQuery({ limit: value }));
    }
    invalid(() => buildFinancialRecordQuery({ page: '999999999999999' }));
  });

  await t.test('unknown parameters are ignored', () => {
    for (const part of buildFinancialRecordQuery({ sort: 'amount', $where: '1' }).sources) assert.deepEqual(part.rawMatch, {});
  });

  await t.test('each source is filtered, sorted and cut before the merge, then paged', () => {
    const { collection, pipeline } = buildFinancialRecordPipeline(buildFinancialRecordQuery({ page: '2', limit: '5' }));
    assert.equal(collection, FINANCIAL_RECORD_SOURCES[0].collection);
    const branch = (stages) => stages.filter((stage) => stage.$match || stage.$sort || stage.$limit).map((stage) => Object.keys(stage)[0]);
    // First source: its own $match, $sort and a cut at page × limit (10), before the merge.
    assert.deepEqual(pipeline[0], { $match: FINANCIAL_RECORD_SOURCES[0].baseMatch });
    const unionAt = pipeline.findIndex((stage) => stage.$unionWith);
    assert.deepEqual(branch(pipeline.slice(0, unionAt)), ['$match', '$sort', '$limit']);
    assert.deepEqual(pipeline[unionAt - 1], { $limit: 10 });
    // Other sources: the same branch inside $unionWith.
    const unions = pipeline.filter((stage) => stage.$unionWith);
    assert.deepEqual(unions.map((stage) => stage.$unionWith.coll), FINANCIAL_RECORD_SOURCES.slice(1).map((source) => source.collection));
    for (const union of unions) {
      assert.deepEqual(branch(union.$unionWith.pipeline), ['$match', '$sort', '$limit']);
      assert.deepEqual(union.$unionWith.pipeline.at(-1), { $limit: 10 });
    }
    // After the merge: sorted again, then the page, then students for the page only.
    const after = pipeline.slice(unionAt + unions.length);
    assert.deepEqual(after.slice(0, 3), [{ $sort: { relevantDate: -1, _id: -1 } }, { $skip: 5 }, { $limit: 5 }]);
    assert.ok(after[3].$lookup, 'students are joined only for the page');
  });

  await t.test('the total is one count per included source', () => {
    const counts = buildFinancialRecordCountPipelines(buildFinancialRecordQuery());
    assert.deepEqual(counts.map((count) => count.collection), FINANCIAL_RECORD_SOURCES.map((source) => source.collection));
    counts.forEach((count, index) => assert.deepEqual(count.pipeline, [{ $match: FINANCIAL_RECORD_SOURCES[index].baseMatch }, { $count: 'count' }]));
  });

  await t.test('records are shaped into the DTO, tolerating missing values', () => {
    const recordId = id();
    const student = id();
    const request = id();
    const date = new Date('2026-10-01T10:00:00Z');
    assert.deepEqual(toFinancialRecordDto({
      _id: recordId, studentRef: student, requestId: request, amountMinor: 150000, settlementOption: 'pay_now',
      reference: { type: 'transaction', value: 'TX-1' }, relevantDate: date, status: 'Paid',
      studentUser: [{ _id: student, fullName: 'Alpha Student', studentProfile: { studentId: '64-12345' } }],
    }), {
      recordId: String(recordId),
      student: { id: String(student), studentId: '64-12345', name: 'Alpha Student' },
      request: { id: String(request) },
      amount: { minor: 150000, currency: 'EGP' },
      settlementOption: 'pay_now',
      reference: { type: 'transaction', value: 'TX-1' },
      relevantDate: date,
      status: 'Paid',
    });
    const sparse = toFinancialRecordDto({ _id: recordId, settlementOption: 'defer_to_next_installment', reference: { type: 'deferred' }, studentUser: [] });
    assert.deepEqual(sparse.student, { id: null, studentId: null, name: null });
    assert.equal(sparse.amount.minor, null);
    assert.equal(sparse.reference.value, null);
    assert.equal(sparse.status, null);
  });
});

// The part of a query for one source ('payment' or 'deferred_charge'), or undefined if left out.
const partOf = (params, key) => buildFinancialRecordQuery(params).sources.find((part) => part.source.key === key);
const sourceKeys = (params) => buildFinancialRecordQuery(params).sources.map((part) => part.source.key);

test('requirement 99: search conditions are built safely', async (t) => {
  await t.test('a blank or missing search adds no condition', () => {
    for (const q of [undefined, '', '   ']) {
      const query = buildFinancialRecordQuery({ q, field: 'studentId' });
      assert.equal(query.studentSearchPattern, null);
      for (const part of query.sources) {
        assert.deepEqual(part.rawMatch, {});
        assert.ok(!('studentSearch' in part));
      }
    }
  });

  await t.test('the default searches student ID, request ID and reference in every source', () => {
    const requestId = id();
    const studentIds = [id(), id()];
    const query = buildFinancialRecordQuery({ q: String(requestId) });
    assert.deepEqual(sourceKeys({ q: String(requestId) }), ['payment', 'deferred_charge']);
    assert.ok(query.studentSearchPattern.test(String(requestId).toUpperCase()), 'student IDs are matched partially, case-insensitively');
    const resolved = applyStudentIds(query, studentIds);
    const branches = resolved.sources.find((part) => part.source.key === 'payment').rawMatch.$and[0].$or;
    assert.equal(branches.length, 3);
    assert.deepEqual(branches[0], { student: { $in: studentIds } });
    assert.ok(branches.some((branch) => branch._id?.equals(requestId)));
    assert.ok(branches.some((branch) => branch.paymentReference instanceof RegExp));
    assert.ok(resolved.sources.find((part) => part.source.key === 'deferred_charge').rawMatch.$and[0].$or.some((branch) => branch.paymentReference instanceof RegExp));
  });

  await t.test('without a well-formed ObjectId, "any" skips the request-ID branch', () => {
    const branches = applyStudentIds(buildFinancialRecordQuery({ q: 'TX-1' }), [id()]).sources[0].rawMatch.$and[0].$or;
    assert.equal(branches.length, 2);
    assert.ok(branches.every((branch) => !('_id' in branch)));
  });

  await t.test('a student-ID search becomes a student _id condition in each source\'s own match', () => {
    const studentIds = [id()];
    const query = buildFinancialRecordQuery({ q: '64-1', field: 'studentId', status: 'Paid' });
    assert.deepEqual(query.sources[0].studentSearch, { mode: 'only' });
    const resolved = applyStudentIds(query, studentIds);
    assert.equal(resolved.studentSearchPattern, null);
    assert.deepEqual(resolved.sources[0].rawMatch, { $and: [{ status: 'Paid' }, { student: { $in: studentIds } }] });
    assert.ok(!('studentSearch' in resolved.sources[0]));
  });

  await t.test('with no matching students, a student-ID search leaves no sources to read', () => {
    const resolved = applyStudentIds(buildFinancialRecordQuery({ q: '99-NOPE', field: 'studentId' }), []);
    assert.deepEqual(resolved.sources, []);
    assert.equal(buildFinancialRecordPipeline(resolved), null);
    assert.deepEqual(buildFinancialRecordCountPipelines(resolved), []);
    // An "any" search still tries the request ID and the reference.
    const any = applyStudentIds(buildFinancialRecordQuery({ q: 'TX-1' }), []);
    assert.deepEqual(any.sources.map((part) => part.rawMatch.$and[0].$or.length), [1, 1]);
  });

  await t.test('one field can be targeted, in each source\'s own field names', () => {
    assert.deepEqual(sourceKeys({ q: 'TX', field: 'transactionReference' }), ['payment'], 'only payments have transaction references');
    assert.ok(partOf({ q: 'TX', field: 'transactionReference' }, 'payment').rawMatch.$and[0].paymentReference instanceof RegExp);
    assert.deepEqual(sourceKeys({ q: 'DEF', field: 'deferredReference' }), ['deferred_charge']);
    assert.ok(partOf({ q: 'DEF', field: 'deferredReference' }, 'deferred_charge').rawMatch.$and[0].paymentReference instanceof RegExp);
    assert.equal(buildFinancialRecordQuery({ q: 'TX', field: 'transactionReference' }).studentSearchPattern, null);
    const requestId = id();
    for (const key of ['payment', 'deferred_charge']) {
      assert.ok(partOf({ q: String(requestId), field: 'requestId' }, key).rawMatch.$and[0]._id.equals(requestId));
    }
  });

  await t.test('a malformed request ID matches nothing instead of failing', () => {
    for (const q of ['abc', '12345678901234567890123z', 'aaaaaaaaaaaa', `${id()}0`]) {
      assert.deepEqual(partOf({ q, field: 'requestId' }, 'payment').rawMatch, { $and: [{ _id: { $in: [] } }] });
    }
  });

  await t.test('regex characters in the search text are matched literally', () => {
    const patternOf = (q) => partOf({ q, field: 'transactionReference' }, 'payment').rawMatch.$and[0].paymentReference;
    assert.ok(patternOf('a.*(b)+[c]$').test('xx a.*(b)+[c]$ yy'));
    assert.ok(!patternOf('a.*(b)+[c]$').test('aXXb'));
    assert.ok(patternOf('tx-1').test('TX-1001'), 'case-insensitive');
  });

  await t.test('bad search parameters are refused', () => {
    invalid(() => buildFinancialRecordQuery({ q: ['a', 'b'] }));
    invalid(() => buildFinancialRecordQuery({ q: { $ne: '' } }));
    invalid(() => buildFinancialRecordQuery({ q: 'x'.repeat(MAX_FINANCIAL_RECORD_SEARCH_LENGTH + 1) }));
    invalid(() => buildFinancialRecordQuery({ q: 'x', field: 'email' }));
    invalid(() => buildFinancialRecordQuery({ field: ['studentId'] }));
  });

  await t.test('a student-ID search uses no per-record lookup for matching', () => {
    const query = buildFinancialRecordQuery({ q: '64', field: 'studentId' });
    assert.throws(() => buildFinancialRecordPipeline(query), /Resolve the student-ID search/, 'an unresolved search cannot be run');
    const { pipeline } = buildFinancialRecordPipeline(applyStudentIds(query, [id()]));
    const unionAt = pipeline.findIndex((stage) => stage.$unionWith);
    assert.ok(!pipeline.slice(0, unionAt).some((stage) => stage.$lookup), 'no lookup in a source branch');
    assert.ok(!pipeline[unionAt].$unionWith.pipeline.some((stage) => stage.$lookup), 'no lookup in a merged source branch');
    assert.equal(pipeline.filter((stage) => stage.$lookup).length, 1, 'one lookup, after paging, for display');
    assert.ok(pipeline.at(-1).$lookup);
    for (const count of buildFinancialRecordCountPipelines(applyStudentIds(query, [id()]))) {
      assert.deepEqual(Object.keys(count.pipeline[0]), ['$match']);
      assert.equal(count.pipeline.length, 2, 'counts are a match and a count only');
    }
  });
});

test('requirement 100: filters are built per source and validated', async (t) => {
  const cairo = { timeZone: 'Africa/Cairo' };
  const rawOf = (params, key) => buildFinancialRecordQuery(params, cairo).sources.find((part) => part.source.key === key)?.rawMatch;

  await t.test('a date range is inclusive, in the university time zone, on each source\'s own date', () => {
    const range = { $gte: new Date('2026-09-30T21:00:00.000Z'), $lt: new Date('2026-10-05T21:00:00.000Z') };
    assert.deepEqual(rawOf({ dateFrom: '2026-10-01', dateTo: '2026-10-05' }, 'payment'), {
      $and: [{ $or: [{ updatedAt: range }, { updatedAt: null, createdAt: range }] }],
    });
    assert.deepEqual(rawOf({ dateFrom: '2026-10-01', dateTo: '2026-10-05' }, 'deferred_charge'), {
      $and: [{ $or: [{ updatedAt: range }, { updatedAt: null, createdAt: range }] }],
    });
    assert.deepEqual(rawOf({ dateFrom: '2026-10-01' }, 'payment').$and[0].$or[0].updatedAt, { $gte: range.$gte });
    assert.deepEqual(rawOf({ dateTo: '2026-10-31' }, 'payment').$and[0].$or[0].updatedAt, { $lt: new Date('2026-10-31T22:00:00.000Z') }, 'end of a month, across the DST change');
    assert.ok(buildFinancialRecordQuery({ dateFrom: '2026-10-05', dateTo: '2026-10-05' }, cairo).sources.length === 2, 'a single day is allowed');
    assert.deepEqual(rawOf({ dateFrom: '', dateTo: '' }, 'payment'), {}, 'empty means not set');
  });

  await t.test('invalid dates and reversed ranges are refused', () => {
    for (const value of ['2026-13-01', '2026-02-30', '01-10-2026', '2026-1-5', 'yesterday', ['2026-10-01'], { $gt: '' }]) {
      invalid(() => buildFinancialRecordQuery({ dateFrom: value }));
      invalid(() => buildFinancialRecordQuery({ dateTo: value }));
    }
    assert.throws(() => buildFinancialRecordQuery({ dateFrom: '2026-10-06', dateTo: '2026-10-05' }), /dateFrom must be on or before dateTo/);
  });

  await t.test('a settlement option leaves out the other source entirely', () => {
    assert.deepEqual(sourceKeys({ settlementOption: 'pay_now' }), ['payment']);
    assert.deepEqual(sourceKeys({ settlementOption: 'defer_to_next_installment' }), ['deferred_charge']);
    for (const value of ['cash', 'PAY_NOW', ['pay_now']]) invalid(() => buildFinancialRecordQuery({ settlementOption: value }));
    assert.deepEqual(Object.keys(SETTLEMENT_OPTIONS), ['pay_now', 'defer_to_next_installment']);
  });

  await t.test('a status filters each source by its own field and leaves out sources that never hold it', () => {
    assert.deepEqual(FINANCIAL_RECORD_STATUS_VALUES, ['Paid', 'Refunded', 'Deferred', 'Cancelled']);
    assert.deepEqual(sourceKeys({ status: 'Paid' }), ['payment']);
    assert.deepEqual(sourceKeys({ status: 'Refunded' }), ['payment']);
    assert.deepEqual(rawOf({ status: 'Paid' }, 'payment'), { $and: [{ status: 'Paid' }] });
    assert.deepEqual(sourceKeys({ status: 'Deferred' }), ['deferred_charge']);
    assert.deepEqual(sourceKeys({ status: 'Cancelled' }), ['deferred_charge']);
    for (const value of ['refunded', 'PAID', ['Paid'], 'Pending']) invalid(() => buildFinancialRecordQuery({ status: value }));
  });

  await t.test('filters and search combine with AND', () => {
    const query = buildFinancialRecordQuery({ settlementOption: 'pay_now', status: 'Paid', dateTo: '2026-09-30', q: 'TX-B1', field: 'transactionReference' }, cairo);
    assert.deepEqual(query.sources.map((part) => part.source.key), ['payment']);
    const conditions = query.sources[0].rawMatch.$and;
    assert.equal(conditions.length, 3);
    assert.ok(conditions[0].$or, 'date');
    assert.deepEqual(conditions[1], { status: 'Paid' });
    assert.ok(conditions[2].paymentReference instanceof RegExp);
    assert.deepEqual(query.filters, { q: 'TX-B1', field: 'transactionReference', dateFrom: '', dateTo: '2026-09-30', settlementOption: 'pay_now', status: 'Paid' });
  });

  await t.test('filters that rule out every source give an empty query, not an error', () => {
    const query = buildFinancialRecordQuery({ settlementOption: 'pay_now', status: 'Deferred' });
    assert.deepEqual(query.sources, []);
    assert.equal(buildFinancialRecordPipeline(query), null);
    assert.deepEqual(buildFinancialRecordCountPipelines(query), []);
  });
});

test('requirement 101: one record is opened with its request and settlement details', async (t) => {
  await t.test('only a well-formed ObjectId is accepted as a record ID', () => {
    const recordId = id();
    assert.ok(readFinancialRecordId(String(recordId)).equals(recordId));
    for (const value of ['', 'abc', 'aaaaaaaaaaaa', `${recordId}0`, '12345678901234567890123z', undefined, ['x'], { $ne: null }]) {
      invalid(() => readFinancialRecordId(value));
    }
  });

  await t.test('the pipeline finds the record by _id in every source and joins once', () => {
    const recordId = id();
    const { collection, pipeline } = buildFinancialRecordDetailPipeline(recordId);
    assert.equal(collection, FINANCIAL_RECORD_SOURCES[0].collection);
    assert.deepEqual(pipeline[0].$match.$and[0], FINANCIAL_RECORD_SOURCES[0].baseMatch, 'only that source\'s requests');
    assert.ok(pipeline[0].$match.$and[1]._id.equals(recordId));
    for (const union of pipeline.filter((stage) => stage.$unionWith)) {
      assert.ok(union.$unionWith.pipeline[0].$match.$and[1]._id.equals(recordId));
    }
    const lookups = pipeline.filter((stage) => stage.$lookup).map((stage) => stage.$lookup.from);
    assert.deepEqual(lookups, ['users', FINANCIAL_RECORD_REQUEST_SOURCE.collection]);
  });

  await t.test('details add the request, the settlement and an empty reversal history', () => {
    const recordId = id();
    const request = recordId;
    const submittedAt = new Date('2026-09-20T09:00:00Z');
    const details = toFinancialRecordDetailsDto({
      _id: recordId, sourceKey: 'deferred_charge', studentRef: id(), requestId: request, amountMinor: 90000,
      settlementOption: 'defer_to_next_installment', reference: { type: 'deferred', value: 'INST-1' }, relevantDate: submittedAt, status: 'Deferred',
      studentUser: [], raw: { settlementOption: 'Installment', createdAt: submittedAt, secretNote: 'never shown' },
      requestDocument: [{ _id: request, totalCreditHours: 3, status: 'Deferred', createdAt: submittedAt, coordinatorDecisionAt: null }],
    });
    assert.deepEqual(details.request, {
      id: String(request), found: true, hoursRequested: 3, status: 'Deferred', submittedAt, decidedAt: null, createdAt: submittedAt, updatedAt: null,
    });
    assert.equal(details.settlement.kind, 'deferred_charge');
    assert.equal(details.settlement.method, 'Installment');
    assert.equal(details.settlement.createdAt, submittedAt);
    assert.deepEqual(details.reversalHistory, []);
    assert.ok(!JSON.stringify(details).includes('never shown'), 'raw source fields are not exposed');
    assert.ok(!('raw' in details));
  });

  await t.test('a missing request is reported, not invented', () => {
    const details = toFinancialRecordDetailsDto({
      _id: id(), sourceKey: 'payment', requestId: id(), settlementOption: 'pay_now', reference: { type: 'transaction', value: null },
      studentUser: [], requestDocument: [],
    });
    assert.equal(details.request.found, false);
    assert.equal(details.request.hoursRequested, null);
    assert.equal(details.settlement.method, null, 'an unknown settlement method is shown as not recorded');
  });
});

test('requirement 127: export columns follow the requirement 98 fields', async (t) => {
  const record = {
    recordId: 'r1', student: { id: 's1', studentId: '64-1', name: 'منى عادل' }, request: { id: 'q1' },
    amount: { minor: 150005, currency: 'EGP' }, settlementOption: 'pay_now',
    reference: { type: 'transaction', value: '=HYPERLINK("x")' }, relevantDate: new Date('2026-10-01T10:00:00Z'), status: 'Paid',
  };
  const cells = Object.fromEntries(FINANCIAL_RECORD_EXPORT_COLUMNS.map((column) => [column.header, column.value(record)]));

  await t.test('amounts are written in pounds without rounding errors', () => {
    assert.equal(cells.Amount, '1500.05');
    const amountOf = (minor) => FINANCIAL_RECORD_EXPORT_COLUMNS.find((column) => column.header === 'Amount').value({ ...record, amount: { minor, currency: 'EGP' } });
    assert.equal(amountOf(5), '0.05');
    assert.equal(amountOf(-50), '-0.50');
    assert.equal(amountOf(null), null);
  });

  await t.test('labels, dates and unsafe text are written safely', () => {
    assert.equal(cells['Settlement option'], 'Paid now');
    assert.equal(cells['Date and time'], formatCsvDateTime(record.relevantDate));
    const csv = toCsv([record], FINANCIAL_RECORD_EXPORT_COLUMNS);
    assert.ok(csv.includes('منى عادل'));
    assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`), 'formula neutralised and quoted');
  });
});

test('requirement 98: Coordinators and Administrators view extra-hours financial records', async (t) => {
  const databaseName = newP7TestDatabaseName();
  let server;
  try {
    await connectP7TestDatabase(databaseName);
    await Promise.all([User.init(), AdvisorMembership.init()]);
    const create = (name, role, extra = {}) => User.create({
      fullName: name, email: `${name.toLowerCase().replaceAll(' ', '.')}@guc.edu.eg`, passwordHash: 'private', role, ...extra,
    });
    const coordinator = await create('Coordinator', 'coordinator');
    const admin = await create('Admin', 'administrator');
    const advisor = await create('Advisor One', 'advisor');
    await AdvisorMembership.create({ advisor: advisor._id, status: 'active' });
    const studentUser = await create('Alpha Student', 'advising_student', { studentProfile: { studentId: '64-12345', scheduleStatus: 'Draft' } });

    const app = express();
    app.use(express.json());
    app.use(session({ secret: randomUUID(), resave: false, saveUninitialized: false }));
    app.post('/test-session/:id', (req, res) => { req.session.userId = req.params.id; res.sendStatus(204); });
    app.use('/api/extra-hours-financial-records', financialRecordRouter);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    async function cookieFor(user) {
      const response = await fetch(`${base}/test-session/${user._id}`, { method: 'POST' });
      return response.headers.get('set-cookie').split(';')[0];
    }
    async function list(query = '', auth) {
      const response = await fetch(`${base}/api/extra-hours-financial-records${query}`, { headers: auth ? { Cookie: auth } : {} });
      return { status: response.status, body: await response.json() };
    }
    const coordinatorCookie = await cookieFor(coordinator);
    // Every case starts with a fresh export count (the limit is checked in its own test).
    t.beforeEach(() => financialExportRateLimitStore.resetAll());

    await t.test('only Coordinators and Administrators may view the list', async () => {
      assert.equal((await list('')).status, 401);
      assert.equal((await list('', await cookieFor(studentUser))).status, 403);
      assert.equal((await list('', await cookieFor(advisor))).status, 403);
      assert.equal((await list('', coordinatorCookie)).status, 200);
      assert.equal((await list('', await cookieFor(admin))).status, 200);
    });

    await t.test('a missing P6 source collection is reported, not shown as "no records"', async (st) => {
      // Loading Person 6's model creates its collection; remove it to see what P7 does without it.
      await ExtraHoursRequest.init();
      await mongoose.connection.db.dropCollection(P6_COLLECTIONS.requests).catch(() => {});
      resetFinancialRecordSourceCheck();
      const warn = st.mock.method(console, 'warn', () => {});
      const emptyPage = { page: 1, limit: DEFAULT_FINANCIAL_RECORD_PAGE_SIZE, total: 0, totalPages: 0 };
      const { requests: requestsName } = P6_COLLECTIONS;

      const listed = await list('', coordinatorCookie);
      assert.equal(listed.status, 200, 'not a 500');
      assert.deepEqual(listed.body, { records: [], pagination: emptyPage, meta: { sourcesMissing: [requestsName] } });
      assert.equal((await list('?q=TX', coordinatorCookie)).status, 200);

      const detail = await fetch(`${base}/api/extra-hours-financial-records/${id()}`, { headers: { Cookie: coordinatorCookie } });
      assert.equal(detail.status, 200, 'not a 404 or 500');
      assert.deepEqual(await detail.json(), { record: null, meta: { sourcesMissing: [requestsName] } });

      const exported = await fetch(`${base}/api/extra-hours-financial-records/export`, { headers: { Cookie: coordinatorCookie } });
      assert.equal(exported.status, 200);
      assert.equal(exported.headers.get('x-financial-record-sources-missing'), requestsName);
      const csv = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await exported.arrayBuffer());
      assert.equal(csv.slice(1).trimEnd().split('\r\n').length, 1, 'header row only');

      // One warning per missing collection per process, however many calls are made.
      assert.equal(warn.mock.callCount(), 1);
      assert.ok(warn.mock.calls.every((call) => /source collection "extra_hours_requests"/.test(call.arguments[0])));
    });

    await t.test('the source check is cached for about a minute, then refreshed', async (st) => {
      resetFinancialRecordSourceCheck();
      st.mock.method(console, 'warn', () => {});
      const { requests: requestsName } = P6_COLLECTIONS;
      assert.deepEqual(LIST_SOURCE_COLLECTIONS, [requestsName], 'both sources read the one requests collection');
      assert.deepEqual(await findMissingFinancialRecordSources(LIST_SOURCE_COLLECTIONS, { now: 0 }), [requestsName]);
      await mongoose.connection.db.createCollection(requestsName);
      assert.deepEqual(await findMissingFinancialRecordSources(LIST_SOURCE_COLLECTIONS, { now: SOURCE_CHECK_TTL_MS - 1 }), [requestsName], 'still cached');
      assert.deepEqual(await findMissingFinancialRecordSources(LIST_SOURCE_COLLECTIONS, { now: SOURCE_CHECK_TTL_MS }), [], 'refreshed');

      // If the check itself fails, nothing is reported missing and the call carries on.
      resetFinancialRecordSourceCheck();
      st.mock.method(mongoose.connection.db, 'listCollections', () => { throw new Error('not authorised'); });
      assert.deepEqual(await findMissingFinancialRecordSources(LIST_SOURCE_COLLECTIONS), []);
      resetFinancialRecordSourceCheck();
    });

    // Person 6 keeps each charge on its extra-hours request (extra_hours_requests). The tests
    // describe charges by what matters to P7; toRequest writes them as Person 6 stores them.
    const requestsCollection = mongoose.connection.db.collection(P6_COLLECTIONS.requests);
    const termId = id();
    const P6_STATUS = { paid: 'Paid', pending: 'Deferred' };
    function toRequest(charge, kind) {
      const { _id, request, amountMinor, transactionReference, chargeReference, paidAt, deferredAt, status, settlementOption, ...rest } = charge;
      const date = paidAt ?? deferredAt;
      return {
        _id: _id ?? request ?? id(),
        advisor: advisor._id, term: termId, courses: [], totalCreditHours: 3,
        totalCostMinor: amountMinor,
        paymentReference: transactionReference ?? chargeReference,
        settlementOption: settlementOption ?? (kind === 'payment' ? 'Wallet' : 'Installment'),
        status: P6_STATUS[status] ?? status,
        ...(date ? { updatedAt: date } : {}),
        ...rest,
      };
    }
    const renameFilter = (filter) => Object.fromEntries(Object.entries(filter).map(([key, value]) => [
      key === 'transactionReference' || key === 'chargeReference' ? 'paymentReference' : key, value]));
    // One stand-in per source with the few collection calls the tests use.
    const sourceCollection = (kind) => {
      const source = FINANCIAL_RECORD_SOURCES.find((candidate) => candidate.key === kind);
      return {
        insertOne: (charge) => requestsCollection.insertOne(toRequest(charge, kind)),
        insertMany: (charges) => requestsCollection.insertMany(charges.map((charge) => toRequest(charge, kind))),
        deleteOne: (filter) => requestsCollection.deleteOne(renameFilter(filter)),
        deleteMany: (filter) => requestsCollection.deleteMany(renameFilter(filter)),
        countDocuments: () => requestsCollection.countDocuments(source.baseMatch),
      };
    };
    const payments = sourceCollection('payment');
    const deferred = sourceCollection('deferred_charge');
    // The record IS the request, so a record's ID and its request ID are the same.
    const requestA = id();
    const requestB = id();
    const paymentId = requestA;
    const deferredId = requestB;
    await payments.insertOne({
      _id: paymentId, student: studentUser._id, amountMinor: 150000,
      transactionReference: 'TX-1001', paidAt: new Date('2026-10-01T10:00:00Z'), status: 'paid',
    });
    await deferred.insertOne({
      _id: deferredId, student: studentUser._id, amountMinor: 90000,
      chargeReference: 'DEF-2001', deferredAt: new Date('2026-10-05T10:00:00Z'), status: 'pending',
    });
    for (let index = 0; index < 23; index += 1) {
      await payments.insertOne({
        student: studentUser._id, request: id(), amountMinor: 1000 + index, transactionReference: `TX-B${index}`,
        paidAt: new Date(Date.UTC(2026, 8, 1, 0, index)), status: 'paid',
      });
    }
    // Requests that are not settled are not financial records.
    await requestsCollection.insertMany([
      { student: studentUser._id, advisor: advisor._id, term: termId, courses: [], totalCreditHours: 3, totalCostMinor: 1, status: 'Pending', settlementOption: null, updatedAt: new Date('2026-10-01T11:00:00Z') },
      { student: studentUser._id, advisor: advisor._id, term: termId, courses: [], totalCreditHours: 3, totalCostMinor: 1, status: 'Awaiting Payment Choice', settlementOption: null, updatedAt: new Date('2026-10-01T11:00:00Z') },
      { student: studentUser._id, advisor: advisor._id, term: termId, courses: [], totalCreditHours: 3, totalCostMinor: 1, status: 'Rejected', settlementOption: null, updatedAt: new Date('2026-10-01T11:00:00Z') },
    ]);
    // The source collections exist now; forget the cached "missing" result.
    resetFinancialRecordSourceCheck();

    await t.test('records from both sources are merged into the DTO, newest first', async () => {
      const { status, body } = await list('?limit=2', coordinatorCookie);
      assert.equal(status, 200);
      assert.equal(body.pagination.total, 25);
      assert.equal(body.pagination.totalPages, 13);
      assert.deepEqual(body.records, [
        {
          recordId: String(deferredId),
          student: { id: String(studentUser._id), studentId: '64-12345', name: 'Alpha Student' },
          request: { id: String(requestB) },
          amount: { minor: 90000, currency: 'EGP' },
          settlementOption: 'defer_to_next_installment',
          reference: { type: 'deferred', value: 'DEF-2001' },
          relevantDate: '2026-10-05T10:00:00.000Z',
          status: 'Deferred',
        },
        {
          recordId: String(paymentId),
          student: { id: String(studentUser._id), studentId: '64-12345', name: 'Alpha Student' },
          request: { id: String(requestA) },
          amount: { minor: 150000, currency: 'EGP' },
          settlementOption: 'pay_now',
          reference: { type: 'transaction', value: 'TX-1001' },
          relevantDate: '2026-10-01T10:00:00.000Z',
          status: 'Paid',
        },
      ]);
    });

    await t.test('pages cover every record exactly once', async () => {
      const seen = [];
      for (let page = 1; page <= 3; page += 1) {
        const { body } = await list(`?page=${page}&limit=10`, coordinatorCookie);
        seen.push(...body.records.map((record) => record.recordId));
      }
      assert.equal(seen.length, 25);
      assert.equal(new Set(seen).size, 25);
      const { body: past } = await list('?page=4&limit=10', coordinatorCookie);
      assert.deepEqual(past.records, []);
      assert.equal(past.pagination.total, 25);
    });

    await t.test('bad paging parameters are refused with 400', async () => {
      for (const query of ['?page=0', '?page=abc', '?limit=-5', '?page=1&page=2']) {
        const { status, body } = await list(query, coordinatorCookie);
        assert.equal(status, 400, query);
        assert.ok(body.error);
      }
    });

    await t.test('requirement 99: records are searched by student ID, request ID or reference', async () => {
      const otherStudent = await create('Beta Student', 'advising_student', { studentProfile: { studentId: '58-99999', scheduleStatus: 'Draft' } });
      const otherPaymentId = id();
      await payments.insertOne({
        _id: otherPaymentId, student: otherStudent._id, request: id(), amountMinor: 5000,
        transactionReference: 'TX-7777', paidAt: new Date('2026-10-02T10:00:00Z'), status: 'paid',
      });
      const ids = async (query) => {
        const { status, body } = await list(query, coordinatorCookie);
        assert.equal(status, 200, query);
        return body.records.map((record) => record.recordId);
      };

      assert.deepEqual(await ids('?field=studentId&q=58-99'), [String(otherPaymentId)]);
      assert.deepEqual(await ids('?q=58-99999'), [String(otherPaymentId)], 'any-field search finds the student ID');
      assert.deepEqual(await ids(`?field=requestId&q=${requestA}`), [String(paymentId)]);
      assert.deepEqual(await ids(`?q=${requestB}`), [String(deferredId)], 'any-field search finds the request ID');
      assert.deepEqual(await ids('?field=transactionReference&q=tx-1001'), [String(paymentId)]);
      assert.deepEqual(await ids('?field=deferredReference&q=DEF-2001'), [String(deferredId)]);
      assert.deepEqual(await ids('?field=transactionReference&q=DEF-2001'), [], 'a deferred reference is not a transaction reference');
      assert.deepEqual(await ids('?field=requestId&q=not-an-id'), []);
      assert.deepEqual(await ids('?q=.*'), [], 'regex input is matched literally');

      const { body } = await list('?q=nothing-matches-this', coordinatorCookie);
      assert.deepEqual(body, { records: [], pagination: { page: 1, limit: DEFAULT_FINANCIAL_RECORD_PAGE_SIZE, total: 0, totalPages: 0 }, meta: { sourcesMissing: [] } });

      const { status } = await list('?field=email&q=x', coordinatorCookie);
      assert.equal(status, 400);
      await payments.deleteOne({ _id: otherPaymentId });
    });

    await t.test('student-ID search resolves students first and gives the same results as the per-record match', async () => {
      // More students, with similar IDs, one without a student ID and one record whose student does not exist.
      const gamma = await create('Gamma Student', 'advising_student', { studentProfile: { studentId: '64-12399', scheduleStatus: 'Draft' } });
      const delta = await create('Delta Student', 'advising_student', { studentProfile: { studentId: '61-55555', scheduleStatus: 'Draft' } });
      const noId = await create('No Id Student', 'advising_student');
      const extra = [
        { student: gamma._id, request: id(), amountMinor: 100, transactionReference: 'TX-G1', paidAt: new Date('2026-10-02T09:00:00Z'), status: 'paid' },
        { student: delta._id, request: id(), amountMinor: 100, transactionReference: 'TX-D1', paidAt: new Date('2026-10-03T09:00:00Z'), status: 'paid' },
        { student: noId._id, request: id(), amountMinor: 100, transactionReference: 'TX-N1', paidAt: new Date('2026-10-04T09:00:00Z'), status: 'paid' },
        { student: id(), request: id(), amountMinor: 100, transactionReference: 'TX-GONE', paidAt: new Date('2026-10-04T10:00:00Z'), status: 'paid' },
      ];
      const inserted = await payments.insertMany(extra);
      const extraDeferred = await deferred.insertOne({
        _id: id(), student: gamma._id, request: id(), amountMinor: 200, chargeReference: 'DEF-G1', deferredAt: new Date('2026-10-06T09:00:00Z'), status: 'pending',
      });
      try {
        const everything = (await list('?limit=100', coordinatorCookie)).body.records;
        // The old rule: a record matches when its student's GUC student ID contains the term, ignoring case.
        const expected = (term, rows = everything) => rows
          .filter((record) => (record.student.studentId ?? '').toLowerCase().includes(term.toLowerCase()))
          .map((record) => record.recordId);
        const found = async (query) => {
          const { status, body } = await list(`${query}&limit=100`, coordinatorCookie);
          assert.equal(status, 200, query);
          assert.equal(body.pagination.total, body.records.length, query);
          return body.records.map((record) => record.recordId);
        };
        for (const term of ['64-12345', '64-123', '64-12399', '64', '5555', '1-5', '99']) {
          assert.deepEqual(await found(`?field=studentId&q=${encodeURIComponent(term)}`), expected(term), term);
        }
        assert.ok(expected('64-123').length > expected('64-12399').length, 'partial matching is exercised');
        assert.deepEqual(await found('?field=studentId&q=64-123&settlementOption=defer_to_next_installment'),
          expected('64-123', everything.filter((record) => record.settlementOption === 'defer_to_next_installment')));
        // "Any field" search still finds students, references and request IDs.
        assert.ok((await found('?q=61-55555')).includes(String(inserted.insertedIds[1])));
        assert.deepEqual(await found('?q=TX-GONE'), [String(inserted.insertedIds[3])], 'a reference still matches when the student is gone');
        // The export uses the same resolved query.
        const response = await fetch(`${base}/api/extra-hours-financial-records/export?field=studentId&q=64-123`, { headers: { Cookie: coordinatorCookie } });
        const csv = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await response.arrayBuffer());
        assert.deepEqual(csv.slice(1).trimEnd().split('\r\n').slice(1).map((line) => line.split(',')[0]), expected('64-123'));
      } finally {
        await payments.deleteMany({ _id: { $in: Object.values(inserted.insertedIds) } });
        await deferred.deleteOne({ _id: extraDeferred.insertedId });
        await User.deleteMany({ _id: { $in: [gamma._id, delta._id, noId._id] } });
      }
    });

    await t.test('a student-ID search with no matching students returns nothing without reading the sources', async (st) => {
      const read = [];
      const original = mongoose.connection.db.collection.bind(mongoose.connection.db);
      st.mock.method(mongoose.connection.db, 'collection', (name, ...rest) => { read.push(name); return original(name, ...rest); });
      const { status, body } = await list('?field=studentId&q=99-NO-SUCH-STUDENT', coordinatorCookie);
      assert.equal(status, 200);
      assert.deepEqual(body.records, []);
      assert.equal(body.pagination.total, 0);
      assert.deepEqual(read.filter((name) => LIST_SOURCE_COLLECTIONS.includes(name)), [], 'no source collection was read');
      // A search that does match a student does read them.
      await list('?field=studentId&q=64-12345', coordinatorCookie);
      assert.ok(read.some((name) => LIST_SOURCE_COLLECTIONS.includes(name)));
    });

    await t.test('requirement 100: records are filtered by date, settlement option and status', async () => {
      const ids = async (query) => {
        const { status, body } = await list(`${query}${query.includes('?') ? '&' : '?'}limit=100`, coordinatorCookie);
        assert.equal(status, 200, query);
        return body.records.map((record) => record.recordId);
      };
      const totalOf = async (query) => (await list(query, coordinatorCookie)).body.pagination.total;

      // Dates are inclusive calendar days in the university time zone (Africa/Cairo by default).
      assert.deepEqual(await ids('?dateFrom=2026-10-01&dateTo=2026-10-01'), [String(paymentId)]);
      assert.deepEqual(await ids('?dateFrom=2026-10-05&dateTo=2026-10-05'), [String(deferredId)], 'dateTo covers the whole day');
      assert.deepEqual(await ids('?dateFrom=2026-10-02'), [String(deferredId)]);
      assert.equal(await totalOf('?dateTo=2026-09-30'), 23);

      // Settlement option and status, each alone.
      assert.deepEqual(await ids('?settlementOption=defer_to_next_installment'), [String(deferredId)]);
      assert.equal(await totalOf('?settlementOption=pay_now'), 24);
      assert.deepEqual(await ids('?status=Deferred'), [String(deferredId)]);
      assert.equal(await totalOf('?status=Paid'), 24);
      assert.equal(await totalOf('?status=Refunded'), 0);

      // Filters and search together (AND).
      assert.equal(await totalOf('?field=transactionReference&q=TX-B1&dateTo=2026-09-30&status=Paid'), 11);
      assert.deepEqual(await ids('?q=64-12345&settlementOption=defer_to_next_installment'), [String(deferredId)], 'student search with a filter');
      const none = await list('?field=transactionReference&q=TX&settlementOption=defer_to_next_installment', coordinatorCookie);
      assert.equal(none.status, 200, 'filters that rule out every source are not an error');
      assert.deepEqual(none.body.records, []);
      assert.equal(none.body.pagination.total, 0);

      // A record without its own date falls back to createdAt, as in the list.
      const undated = await payments.insertOne({
        student: studentUser._id, request: id(), amountMinor: 700, transactionReference: 'TX-UNDATED', status: 'paid',
        createdAt: new Date('2026-11-03T10:00:00Z'),
      });
      assert.deepEqual(await ids('?dateFrom=2026-11-03&dateTo=2026-11-03'), [String(undated.insertedId)]);
      await payments.deleteOne({ _id: undated.insertedId });

      // Paging after the per-source cut and merge matches the unpaged order exactly.
      const everything = await ids('');
      const paged = [];
      for (let pageNumber = 1; pageNumber <= 4; pageNumber += 1) {
        const { body } = await list(`?limit=7&page=${pageNumber}`, coordinatorCookie);
        paged.push(...body.records.map((record) => record.recordId));
      }
      assert.deepEqual(paged, everything);

      // Invalid values are refused with a message.
      for (const query of ['?status=refunded', '?settlementOption=cash', '?dateFrom=2026-02-30', '?dateTo=10-05-2026', '?dateFrom=2026-10-06&dateTo=2026-10-05', '?status=Paid&status=Deferred', '?status=Pending']) {
        const { status, body } = await list(query, coordinatorCookie);
        assert.equal(status, 400, query);
        assert.ok(body.error, query);
      }

      // The export uses the same builder, so it matches the filtered list row for row.
      const filtered = '?settlementOption=pay_now&dateTo=2026-09-30&field=transactionReference&q=TX-B2';
      const response = await fetch(`${base}/api/extra-hours-financial-records/export${filtered}`, { headers: { Cookie: coordinatorCookie } });
      assert.equal(response.status, 200);
      const csv = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await response.arrayBuffer());
      const exportedIds = csv.slice(1).trimEnd().split('\r\n').slice(1).map((line) => line.split(',')[0]);
      assert.deepEqual(exportedIds, await ids(filtered));
      assert.equal(exportedIds.length, 4, 'TX-B2 and TX-B20..22');
    });

    await t.test('requirement 101: a record opens with its request and settlement details', async () => {
      // The request's own details live on the same document.
      await requestsCollection.updateOne({ _id: requestA }, { $set: {
        totalCreditHours: 4, createdAt: new Date('2026-09-28T08:00:00Z'), coordinatorDecisionAt: new Date('2026-09-29T08:00:00Z'),
      } });
      const open = async (recordId, auth = coordinatorCookie) => {
        const response = await fetch(`${base}/api/extra-hours-financial-records/${recordId}`, { headers: auth ? { Cookie: auth } : {} });
        return { status: response.status, body: await response.json() };
      };

      const { status, body } = await open(paymentId);
      assert.equal(status, 200);
      assert.equal(body.record.recordId, String(paymentId));
      assert.deepEqual(body.record.student, { id: String(studentUser._id), studentId: '64-12345', name: 'Alpha Student' });
      assert.deepEqual(body.record.request, {
        id: String(requestA), found: true, hoursRequested: 4, status: 'Paid',
        submittedAt: '2026-09-28T08:00:00.000Z', decidedAt: '2026-09-29T08:00:00.000Z',
        createdAt: '2026-09-28T08:00:00.000Z', updatedAt: '2026-10-01T10:00:00.000Z',
      });
      assert.deepEqual(body.record.settlement, {
        kind: 'payment', reference: { type: 'transaction', value: 'TX-1001' }, amount: { minor: 150000, currency: 'EGP' },
        date: '2026-10-01T10:00:00.000Z', status: 'Paid', method: 'Wallet',
        createdAt: '2026-09-28T08:00:00.000Z', updatedAt: '2026-10-01T10:00:00.000Z',
      });
      assert.deepEqual(body.record.reversalHistory, []);
      assert.deepEqual(body.record.reversal, { eligible: true, kind: 'refund', reason: null }, 'requirement 102 can refund it');

      const { body: deferredBody } = await open(deferredId, await cookieFor(admin));
      assert.equal(deferredBody.record.settlement.kind, 'deferred_charge');
      assert.equal(deferredBody.record.settlement.method, 'Installment');
      assert.equal(deferredBody.record.request.found, true, 'the record is its own request');
      assert.deepEqual(deferredBody.record.reversal, { eligible: true, kind: 'cancellation', reason: null });

      // A request that is not settled is not a financial record.
      const pending = await requestsCollection.findOne({ status: 'Pending' });
      assert.equal((await open(pending._id)).status, 404);

      assert.equal((await open(id())).status, 404);
      for (const bad of ['abc', 'aaaaaaaaaaaa', `${paymentId}0`]) assert.equal((await open(bad)).status, 400, bad);
      assert.equal((await open(paymentId, null)).status, 401);
      assert.equal((await open(paymentId, await cookieFor(advisor))).status, 403);
      assert.equal((await open(paymentId, await cookieFor(studentUser))).status, 403);
    });

    await t.test('requirement 127: the displayed search is exported as CSV', async () => {
      const exportCsv = async (query = '', auth = coordinatorCookie) => {
        const response = await fetch(`${base}/api/extra-hours-financial-records/export${query}`, { headers: auth ? { Cookie: auth } : {} });
        // response.text() strips a leading BOM; decode the raw bytes and keep it.
        return { response, text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(await response.arrayBuffer()) };
      };
      const rows = (text) => text.slice(1).trimEnd().split('\r\n');

      const { response, text } = await exportCsv('?field=transactionReference&q=TX-B1&page=3&limit=1');
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type'), /^text\/csv; charset=utf-8/);
      assert.match(response.headers.get('content-disposition'), /^attachment; filename="extra-hours-financial-records-\d{8}-\d{6}\.csv"$/);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.ok(text.startsWith('﻿'));
      const lines = rows(text);
      assert.equal(lines[0], 'Record ID,Student ID,Student name,Request ID,Amount,Currency,Settlement option,Reference type,Reference,Date and time,Status');
      // TX-B1 and TX-B10..TX-B19: every match, ignoring page and limit, in list order.
      const { body: listed } = await list('?field=transactionReference&q=TX-B1&limit=100', coordinatorCookie);
      assert.equal(lines.length - 1, listed.pagination.total);
      assert.deepEqual(lines.slice(1).map((line) => line.split(',')[0]), listed.records.map((record) => record.recordId));

      const all = rows((await exportCsv('')).text);
      assert.equal(all.length - 1, 25);
      const deferredRow = all.find((line) => line.startsWith(String(deferredId)));
      assert.equal(deferredRow, `${deferredId},64-12345,Alpha Student,${requestB},900.00,EGP,Deferred to next installment,deferred,DEF-2001,${formatCsvDateTime('2026-10-05T10:00:00Z')},Deferred`);

      assert.equal(rows((await exportCsv('?q=nothing-matches-this')).text).length, 1, 'just the header');
      assert.equal((await exportCsv('?field=email&q=x')).response.status, 400);
      assert.equal((await exportCsv('', null)).response.status, 401);
      assert.equal((await exportCsv('', await cookieFor(advisor))).response.status, 403);
      assert.equal((await exportCsv('', await cookieFor(studentUser))).response.status, 403);
      assert.equal((await exportCsv('', await cookieFor(admin))).response.status, 200);
    });

    await t.test('requirement 127: the streamed export is byte-identical to the buffered CSV for the same data', async () => {
      // Values that exercise quoting, formula protection and UTF-8.
      const arabic = await create('Arabic Student', 'advising_student', { studentProfile: { studentId: '64-77777', scheduleStatus: 'Draft' } });
      await User.updateOne({ _id: arabic._id }, { $set: { fullName: 'منى عادل, "ثانية"' } });
      const tricky = await payments.insertMany([
        { student: arabic._id, request: id(), amountMinor: 123456, transactionReference: '=HYPERLINK("x")', paidAt: new Date('2026-10-07T09:00:00Z'), status: 'paid' },
        { student: arabic._id, request: id(), amountMinor: 5, transactionReference: ' padded, "ref" ', paidAt: new Date('2026-10-07T10:00:00Z'), status: 'paid' },
      ]);
      try {
        for (const query of ['', '?field=studentId&q=64-77777', '?settlementOption=pay_now&dateTo=2026-09-30', '?q=nothing-matches-this']) {
          // What the export produced before streaming: toCsv over the same records.
          const listed = (await list(`${query}${query ? '&' : '?'}limit=100`, coordinatorCookie)).body.records;
          const buffered = Buffer.from(toCsv(listed, FINANCIAL_RECORD_EXPORT_COLUMNS), 'utf8');
          const response = await fetch(`${base}/api/extra-hours-financial-records/export${query}`, { headers: { Cookie: coordinatorCookie } });
          assert.equal(response.status, 200, query);
          const streamed = Buffer.from(await response.arrayBuffer());
          assert.ok(streamed.equals(buffered), `byte-identical for "${query}"`);
        }
      } finally {
        await payments.deleteMany({ _id: { $in: Object.values(tricky.insertedIds) } });
        await User.deleteOne({ _id: arabic._id });
      }
    });

    // A cursor stand-in for the export query, so disconnects and failures can be timed exactly.
    function fakeExportCursor({ failAfter } = {}) {
      const state = { yielded: 0, closeCalls: 0, closed: false };
      return {
        state,
        async close() { state.closeCalls += 1; state.closed = true; },
        async* [Symbol.asyncIterator]() {
          for (let index = 0; !state.closed; index += 1) {
            if (index === failAfter) throw new Error('simulated failure mid-stream');
            await new Promise((resolve) => setTimeout(resolve, 2));
            state.yielded += 1;
            yield {
              _id: id(), studentRef: id(), requestId: id(), amountMinor: 100, settlementOption: 'pay_now',
              reference: { type: 'transaction', value: `TX-STREAM-${index}-${'x'.repeat(200)}` }, relevantDate: new Date(), status: 'Paid', studentUser: [],
            };
          }
        },
      };
    }
    // Serves the fake cursor for the export's main query only (counts still run for real).
    function useFakeExportCursor(st, cursor) {
      const db = mongoose.connection.db;
      const original = db.collection.bind(db);
      st.mock.method(db, 'collection', (name, ...rest) => {
        const collection = original(name, ...rest);
        if (LIST_SOURCE_COLLECTIONS.includes(name)) {
          const aggregate = collection.aggregate.bind(collection);
          collection.aggregate = (pipeline, options) => (options?.allowDiskUse ? cursor : aggregate(pipeline, options));
        }
        return collection;
      });
    }
    const waitFor = async (check, label) => {
      for (let tries = 0; tries < 300 && !check(); tries += 1) await new Promise((resolve) => setTimeout(resolve, 10));
      assert.ok(check(), label);
    };

    await t.test('requirement 127: the export streams, and a client disconnect closes the cursor', async (st) => {
      const cursor = fakeExportCursor();
      useFakeExportCursor(st, cursor);
      const controller = new AbortController();
      const response = await fetch(`${base}/api/extra-hours-financial-records/export`, { headers: { Cookie: coordinatorCookie }, signal: controller.signal });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('transfer-encoding'), 'chunked', 'sent in pieces, not as one buffered body');
      assert.equal(response.headers.get('content-length'), null);
      assert.match(response.headers.get('content-disposition'), /^attachment; filename="extra-hours-financial-records-\d{8}-\d{6}\.csv"$/);
      const reader = response.body.getReader();
      const { value } = await reader.read();
      assert.equal(Buffer.from(value).subarray(0, 3).toString('hex'), 'efbbbf', 'the BOM comes first');
      controller.abort();
      await reader.cancel().catch(() => {});
      await waitFor(() => cursor.state.closeCalls > 0, 'the cursor is closed after the client disconnects');
      const yieldedAtClose = cursor.state.yielded;
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.ok(cursor.state.yielded <= yieldedAtClose + 1, 'nothing more is read after the disconnect');
    });

    await t.test('requirement 127: an error mid-stream ends the response and is logged', async (st) => {
      const cursor = fakeExportCursor({ failAfter: 3 });
      useFakeExportCursor(st, cursor);
      const logged = st.mock.method(console, 'error', () => {});
      const response = await fetch(`${base}/api/extra-hours-financial-records/export`, { headers: { Cookie: coordinatorCookie } });
      assert.equal(response.status, 200, 'headers were already sent');
      await assert.rejects(response.arrayBuffer(), 'the download fails instead of looking complete');
      await waitFor(() => cursor.state.closeCalls > 0, 'the cursor is closed');
      assert.ok(logged.mock.calls.some((call) => /while streaming/.test(call.arguments[0]) && /simulated failure/.test(call.arguments[1])));
    });

    await t.test('requirement 127: an export over the row cap is refused with a clear message', async () => {
      const bulk = Array.from({ length: MAX_FINANCIAL_RECORD_EXPORT_ROWS - 24 }, (_, index) => ({
        student: studentUser._id, request: id(), amountMinor: 100, transactionReference: `BULK-${index}`,
        paidAt: new Date(Date.UTC(2025, 0, 1, 0, 0, index)), status: 'paid',
      }));
      await payments.insertMany(bulk);
      // 25 existing + (cap - 24) = cap + 1 records.
      const response = await fetch(`${base}/api/extra-hours-financial-records/export`, { headers: { Cookie: coordinatorCookie } });
      assert.equal(response.status, 422);
      assert.match((await response.json()).error, /10,001 records match this search, but an export can contain at most 10,000/);
      const narrowed = await fetch(`${base}/api/extra-hours-financial-records/export?field=deferredReference&q=DEF`, { headers: { Cookie: coordinatorCookie } });
      assert.equal(narrowed.status, 200, 'a narrower search still exports');
      await payments.deleteMany({ transactionReference: /^BULK-/ });
    });

    await t.test('exports ignore page and limit; the list still validates them', async () => {
      const exported = await fetch(`${base}/api/extra-hours-financial-records/export?page=0&limit=abc`, { headers: { Cookie: coordinatorCookie } });
      assert.equal(exported.status, 200);
      const whole = await fetch(`${base}/api/extra-hours-financial-records/export`, { headers: { Cookie: coordinatorCookie } });
      assert.ok(Buffer.from(await exported.arrayBuffer()).equals(Buffer.from(await whole.arrayBuffer())), 'same file as without paging');
      assert.equal((await list('?page=0', coordinatorCookie)).status, 400);
      assert.equal((await list('?limit=abc', coordinatorCookie)).status, 400);
    });

    await t.test('exports are limited per user; the list is not', async () => {
      const exportAs = (cookie) => fetch(`${base}/api/extra-hours-financial-records/export`, { headers: { Cookie: cookie } });
      for (let attempt = 1; attempt <= EXPORT_RATE_LIMIT; attempt += 1) {
        const response = await exportAs(coordinatorCookie);
        assert.equal(response.status, 200, `export ${attempt}`);
        await response.arrayBuffer();
      }
      const limited = await exportAs(coordinatorCookie);
      assert.equal(limited.status, 429);
      assert.match((await limited.json()).error, /at most 10 times a minute/);
      assert.ok(Number(limited.headers.get('retry-after')) > 0, 'says how long to wait');
      const otherUser = await exportAs(await cookieFor(admin));
      assert.equal(otherUser.status, 200, 'counted per user');
      await otherUser.arrayBuffer();
      for (let attempt = 0; attempt < EXPORT_RATE_LIMIT + 2; attempt += 1) {
        assert.equal((await list('', coordinatorCookie)).status, 200, 'the list is not rate-limited');
      }
    });

    await t.test('the list is read-only', async () => {
      const response = await fetch(`${base}/api/extra-hours-financial-records`, { method: 'POST', headers: { Cookie: coordinatorCookie } });
      assert.equal(response.status, 404);
      assert.equal(await payments.countDocuments(), 24);
      assert.equal(await deferred.countDocuments(), 1);
    });
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await dropP7TestDatabase(databaseName);
  }
});
