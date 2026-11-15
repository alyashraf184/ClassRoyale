import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import session from 'express-session';
import mongoose from 'mongoose';
import { connectToTestDatabase, dropTestDatabase } from './mongoTestDatabase.js';
import User from '../src/models/User.js';
import AdvisorMembership from '../src/models/AdvisorMembership.js';
import financialRecordRouter from '../src/routes/financialRecordRoutes.js';
import {
  buildFinancialRecordQuery, DEFAULT_FINANCIAL_RECORD_PAGE_SIZE, FinancialRecordError, MAX_FINANCIAL_RECORD_PAGE_SIZE,
  MAX_FINANCIAL_RECORD_SEARCH_LENGTH,
} from '../src/services/financialRecordQuery.js';
import { readFinancialRecordId } from '../src/services/financialRecordQuery.js';
import {
  buildFinancialRecordDetailPipeline, buildFinancialRecordPipeline, FINANCIAL_RECORD_EXPORT_COLUMNS, MAX_FINANCIAL_RECORD_EXPORT_ROWS,
  toFinancialRecordDetailsDto, toFinancialRecordDto,
} from '../src/services/financialRecordService.js';
import { formatCsvDateTime, toCsv } from '../src/utils/csvExport.js';
import { FINANCIAL_RECORD_REQUEST_SOURCE, FINANCIAL_RECORD_SOURCES } from '../src/services/financialRecordSources.js';

const id = () => new mongoose.Types.ObjectId();
const invalid = (fn) => assert.throws(fn, (error) => error instanceof FinancialRecordError && error.code === 'INVALID_INPUT');

// These need no database.
test('requirement 98: the financial-record query is built from request parameters', async (t) => {
  await t.test('defaults to the first page, newest first, with no filter', () => {
    assert.deepEqual(buildFinancialRecordQuery(), {
      filter: {}, joinStudentsBeforeFilter: false, sort: { relevantDate: -1, _id: -1 }, page: 1, limit: DEFAULT_FINANCIAL_RECORD_PAGE_SIZE, skip: 0,
    });
    assert.deepEqual(buildFinancialRecordQuery({}).filter, {});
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
    assert.deepEqual(buildFinancialRecordQuery({ sort: 'amount', $where: '1' }).filter, {});
  });

  await t.test('the pipeline reads every source once and joins students after paging', () => {
    const { collection, pipeline } = buildFinancialRecordPipeline(buildFinancialRecordQuery({ page: '2', limit: '5' }));
    assert.equal(collection, FINANCIAL_RECORD_SOURCES[0].collection);
    const unions = pipeline.filter((stage) => stage.$unionWith).map((stage) => stage.$unionWith.coll);
    assert.deepEqual(unions, FINANCIAL_RECORD_SOURCES.slice(1).map((source) => source.collection));
    const facet = pipeline.at(-1).$facet.records;
    assert.deepEqual(facet.slice(0, 2), [{ $skip: 5 }, { $limit: 5 }]);
    assert.ok(facet[2].$lookup, 'students are joined only for the page');
  });

  await t.test('records are shaped into the DTO, tolerating missing values', () => {
    const recordId = id();
    const student = id();
    const request = id();
    const date = new Date('2026-10-01T10:00:00Z');
    assert.deepEqual(toFinancialRecordDto({
      _id: recordId, studentRef: student, requestId: request, amountMinor: 150000, settlementOption: 'pay_now',
      reference: { type: 'transaction', value: 'TX-1' }, relevantDate: date, status: 'paid',
      studentUser: [{ _id: student, fullName: 'Alpha Student', studentProfile: { studentId: '64-12345' } }],
    }), {
      recordId: String(recordId),
      student: { id: String(student), studentId: '64-12345', name: 'Alpha Student' },
      request: { id: String(request) },
      amount: { minor: 150000, currency: 'EGP' },
      settlementOption: 'pay_now',
      reference: { type: 'transaction', value: 'TX-1' },
      relevantDate: date,
      status: 'paid',
    });
    const sparse = toFinancialRecordDto({ _id: recordId, settlementOption: 'defer_to_next_installment', reference: { type: 'deferred' }, studentUser: [] });
    assert.deepEqual(sparse.student, { id: null, studentId: null, name: null });
    assert.equal(sparse.amount.minor, null);
    assert.equal(sparse.reference.value, null);
    assert.equal(sparse.status, null);
  });
});

test('requirement 99: search conditions are built safely', async (t) => {
  const conditionOf = (params) => buildFinancialRecordQuery(params).filter.$and[0];

  await t.test('a blank or missing search adds no condition', () => {
    for (const q of [undefined, '', '   ']) {
      const query = buildFinancialRecordQuery({ q, field: 'studentId' });
      assert.deepEqual(query.filter, {});
      assert.equal(query.joinStudentsBeforeFilter, false);
    }
  });

  await t.test('the default searches all four fields and joins students first', () => {
    const requestId = id();
    const query = buildFinancialRecordQuery({ q: String(requestId) });
    assert.equal(query.joinStudentsBeforeFilter, true);
    const branches = query.filter.$and[0].$or;
    assert.equal(branches.length, 4);
    assert.ok(branches.some((branch) => branch.requestId?.equals(requestId)));
  });

  await t.test('without a well-formed ObjectId, "any" skips the request-ID branch', () => {
    const branches = conditionOf({ q: 'TX-1' }).$or;
    assert.equal(branches.length, 3);
    assert.ok(branches.every((branch) => !('requestId' in branch)));
  });

  await t.test('one field can be targeted', () => {
    assert.deepEqual(Object.keys(conditionOf({ q: '64-1', field: 'studentId' })), ['studentUser.studentProfile.studentId']);
    assert.equal(conditionOf({ q: 'TX', field: 'transactionReference' })['reference.type'], 'transaction');
    assert.equal(conditionOf({ q: 'DEF', field: 'deferredReference' })['reference.type'], 'deferred');
    assert.equal(buildFinancialRecordQuery({ q: 'TX', field: 'transactionReference' }).joinStudentsBeforeFilter, false);
  });

  await t.test('a malformed request ID matches nothing instead of failing', () => {
    for (const q of ['abc', '12345678901234567890123z', 'aaaaaaaaaaaa', `${id()}0`]) {
      assert.deepEqual(conditionOf({ q, field: 'requestId' }), { _id: { $in: [] } });
    }
  });

  await t.test('regex characters in the search text are matched literally', () => {
    const pattern = conditionOf({ q: 'a.*(b)+[c]$', field: 'transactionReference' })['reference.value'];
    assert.ok(pattern.test('xx a.*(b)+[c]$ yy'));
    assert.ok(!pattern.test('aXXb'));
    assert.ok(conditionOf({ q: 'tx-1', field: 'transactionReference' })['reference.value'].test('TX-1001'), 'case-insensitive');
  });

  await t.test('bad search parameters are refused', () => {
    invalid(() => buildFinancialRecordQuery({ q: ['a', 'b'] }));
    invalid(() => buildFinancialRecordQuery({ q: { $ne: '' } }));
    invalid(() => buildFinancialRecordQuery({ q: 'x'.repeat(MAX_FINANCIAL_RECORD_SEARCH_LENGTH + 1) }));
    invalid(() => buildFinancialRecordQuery({ q: 'x', field: 'email' }));
    invalid(() => buildFinancialRecordQuery({ field: ['studentId'] }));
  });

  await t.test('a student-ID search joins students before filtering', () => {
    const { pipeline } = buildFinancialRecordPipeline(buildFinancialRecordQuery({ q: '64', field: 'studentId' }));
    const lookupAt = pipeline.findIndex((stage) => stage.$lookup);
    const matchAt = pipeline.findIndex((stage) => stage.$match);
    assert.ok(lookupAt !== -1 && lookupAt < matchAt);
    assert.ok(!pipeline.at(-1).$facet.records.some((stage) => stage.$lookup), 'students are joined only once');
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
    assert.ok(pipeline[0].$match._id.equals(recordId));
    for (const union of pipeline.filter((stage) => stage.$unionWith)) {
      assert.ok(union.$unionWith.pipeline[0].$match._id.equals(recordId));
    }
    const lookups = pipeline.filter((stage) => stage.$lookup).map((stage) => stage.$lookup.from);
    assert.deepEqual(lookups, ['users', FINANCIAL_RECORD_REQUEST_SOURCE.collection]);
  });

  await t.test('details add the request, the settlement and an empty reversal history', () => {
    const recordId = id();
    const request = id();
    const installment = id();
    const submittedAt = new Date('2026-09-20T09:00:00Z');
    const details = toFinancialRecordDetailsDto({
      _id: recordId, sourceKey: 'deferred_charge', studentRef: id(), requestId: request, amountMinor: 90000,
      settlementOption: 'defer_to_next_installment', reference: { type: 'deferred', value: 'DEF-1' }, relevantDate: submittedAt, status: 'pending',
      studentUser: [], raw: { installment, createdAt: submittedAt, secretNote: 'never shown' },
      requestDocument: [{ _id: request, requestedHours: 3, status: 'approved', submittedAt, decidedAt: null }],
    });
    assert.deepEqual(details.request, {
      id: String(request), found: true, hoursRequested: 3, status: 'approved', submittedAt, decidedAt: null, createdAt: null, updatedAt: null,
    });
    assert.equal(details.settlement.kind, 'deferred_charge');
    assert.equal(details.settlement.installment, String(installment));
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
    assert.ok(!('installment' in details.settlement), 'payments have no installment');
  });
});

test('requirement 127: export columns follow the requirement 98 fields', async (t) => {
  const record = {
    recordId: 'r1', student: { id: 's1', studentId: '64-1', name: 'منى عادل' }, request: { id: 'q1' },
    amount: { minor: 150005, currency: 'EGP' }, settlementOption: 'pay_now',
    reference: { type: 'transaction', value: '=HYPERLINK("x")' }, relevantDate: new Date('2026-10-01T10:00:00Z'), status: 'paid',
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
  const databaseName = `bt_${randomUUID().replaceAll('-', '')}`;
  let server;
  try {
    await connectToTestDatabase(databaseName);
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

    await t.test('only Coordinators and Administrators may view the list', async () => {
      assert.equal((await list('')).status, 401);
      assert.equal((await list('', await cookieFor(studentUser))).status, 403);
      assert.equal((await list('', await cookieFor(advisor))).status, 403);
      assert.equal((await list('', coordinatorCookie)).status, 200);
      assert.equal((await list('', await cookieFor(admin))).status, 200);
    });

    await t.test('without any P6 data the list is empty, not an error', async () => {
      const { status, body } = await list('', coordinatorCookie);
      assert.equal(status, 200);
      assert.deepEqual(body, { records: [], pagination: { page: 1, limit: DEFAULT_FINANCIAL_RECORD_PAGE_SIZE, total: 0, totalPages: 0 } });
    });

    // Documents shaped as the assumed P6 contract (docs/p7/P6_CONTRACT.md).
    const [payments, deferred] = FINANCIAL_RECORD_SOURCES.map((source) => mongoose.connection.db.collection(source.collection));
    const requestA = id();
    const requestB = id();
    const paymentId = id();
    const deferredId = id();
    await payments.insertOne({
      _id: paymentId, student: studentUser._id, request: requestA, amountMinor: 150000,
      transactionReference: 'TX-1001', paidAt: new Date('2026-10-01T10:00:00Z'), status: 'paid',
    });
    await deferred.insertOne({
      _id: deferredId, student: studentUser._id, request: requestB, amountMinor: 90000,
      chargeReference: 'DEF-2001', deferredAt: new Date('2026-10-05T10:00:00Z'), status: 'pending',
    });
    for (let index = 0; index < 23; index += 1) {
      await payments.insertOne({
        student: studentUser._id, request: id(), amountMinor: 1000 + index, transactionReference: `TX-B${index}`,
        paidAt: new Date(Date.UTC(2026, 8, 1, 0, index)), status: 'paid',
      });
    }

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
          status: 'pending',
        },
        {
          recordId: String(paymentId),
          student: { id: String(studentUser._id), studentId: '64-12345', name: 'Alpha Student' },
          request: { id: String(requestA) },
          amount: { minor: 150000, currency: 'EGP' },
          settlementOption: 'pay_now',
          reference: { type: 'transaction', value: 'TX-1001' },
          relevantDate: '2026-10-01T10:00:00.000Z',
          status: 'paid',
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
      assert.deepEqual(body, { records: [], pagination: { page: 1, limit: DEFAULT_FINANCIAL_RECORD_PAGE_SIZE, total: 0, totalPages: 0 } });

      const { status } = await list('?field=email&q=x', coordinatorCookie);
      assert.equal(status, 400);
      await payments.deleteOne({ _id: otherPaymentId });
    });

    await t.test('requirement 101: a record opens with its request and settlement details', async () => {
      const requests = mongoose.connection.db.collection(FINANCIAL_RECORD_REQUEST_SOURCE.collection);
      await requests.insertOne({
        _id: requestA, student: studentUser._id, requestedHours: 3, status: 'approved',
        submittedAt: new Date('2026-09-28T08:00:00Z'), decidedAt: new Date('2026-09-29T08:00:00Z'),
      });
      const installment = id();
      await deferred.updateOne({ _id: deferredId }, { $set: { installment } });
      const open = async (recordId, auth = coordinatorCookie) => {
        const response = await fetch(`${base}/api/extra-hours-financial-records/${recordId}`, { headers: auth ? { Cookie: auth } : {} });
        return { status: response.status, body: await response.json() };
      };

      const { status, body } = await open(paymentId);
      assert.equal(status, 200);
      assert.equal(body.record.recordId, String(paymentId));
      assert.deepEqual(body.record.student, { id: String(studentUser._id), studentId: '64-12345', name: 'Alpha Student' });
      assert.deepEqual(body.record.request, {
        id: String(requestA), found: true, hoursRequested: 3, status: 'approved',
        submittedAt: '2026-09-28T08:00:00.000Z', decidedAt: '2026-09-29T08:00:00.000Z', createdAt: null, updatedAt: null,
      });
      assert.deepEqual(body.record.settlement, {
        kind: 'payment', reference: { type: 'transaction', value: 'TX-1001' }, amount: { minor: 150000, currency: 'EGP' },
        date: '2026-10-01T10:00:00.000Z', status: 'paid', createdAt: null, updatedAt: null,
      });
      assert.deepEqual(body.record.reversalHistory, []);

      const { body: deferredBody } = await open(deferredId, await cookieFor(admin));
      assert.equal(deferredBody.record.settlement.kind, 'deferred_charge');
      assert.equal(deferredBody.record.settlement.installment, String(installment));
      assert.equal(deferredBody.record.request.found, false, 'requestB has no request document');

      assert.equal((await open(id())).status, 404);
      for (const bad of ['abc', 'aaaaaaaaaaaa', `${paymentId}0`]) assert.equal((await open(bad)).status, 400, bad);
      assert.equal((await open(paymentId, null)).status, 401);
      assert.equal((await open(paymentId, await cookieFor(advisor))).status, 403);
      assert.equal((await open(paymentId, await cookieFor(studentUser))).status, 403);
    });

    await t.test('requirement 127: the displayed search is exported as CSV', async () => {
      const exportCsv = async (query = '', auth = coordinatorCookie) => {
        const response = await fetch(`${base}/api/extra-hours-financial-records/export${query}`, { headers: auth ? { Cookie: auth } : {} });
        return { response, text: await response.text() };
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
      assert.equal(deferredRow, `${deferredId},64-12345,Alpha Student,${requestB},900.00,EGP,Deferred to next installment,deferred,DEF-2001,${formatCsvDateTime('2026-10-05T10:00:00Z')},pending`);

      assert.equal(rows((await exportCsv('?q=nothing-matches-this')).text).length, 1, 'just the header');
      assert.equal((await exportCsv('?field=email&q=x')).response.status, 400);
      assert.equal((await exportCsv('', null)).response.status, 401);
      assert.equal((await exportCsv('', await cookieFor(advisor))).response.status, 403);
      assert.equal((await exportCsv('', await cookieFor(studentUser))).response.status, 403);
      assert.equal((await exportCsv('', await cookieFor(admin))).response.status, 200);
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

    await t.test('the list is read-only', async () => {
      const response = await fetch(`${base}/api/extra-hours-financial-records`, { method: 'POST', headers: { Cookie: coordinatorCookie } });
      assert.equal(response.status, 404);
      assert.equal(await payments.countDocuments(), 24);
      assert.equal(await deferred.countDocuments(), 1);
    });
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await dropTestDatabase(databaseName);
  }
});
