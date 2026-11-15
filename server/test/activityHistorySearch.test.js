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
import activityHistorySearchRouter, { EXPORT_RATE_LIMIT, historyExportRateLimitStore } from '../src/routes/activityHistorySearchRoutes.js';
import {
  ActivityHistoryError, buildActivityHistoryQuery, DEFAULT_ACTIVITY_HISTORY_PAGE_SIZE,
  MAX_ACTIVITY_HISTORY_PAGE_SIZE, MAX_ACTIVITY_HISTORY_SEARCH_LENGTH,
} from '../src/services/activityHistoryQuery.js';
import { MAX_ACTIVITY_HISTORY_EXPORT_ROWS, toActivityHistoryDto } from '../src/services/activityHistorySearchService.js';
import { ACTIVITY_HISTORY_SOURCE } from '../src/services/activityHistorySources.js';

const id = () => new mongoose.Types.ObjectId();
const invalid = (fn) => assert.throws(fn, (error) => error instanceof ActivityHistoryError && error.code === 'INVALID_INPUT');
const conditionOf = (params) => buildActivityHistoryQuery(params).filter.$and[0];

// These need no database.
test('requirement 125: the activity history query is built safely', async (t) => {
  await t.test('defaults to the first page, newest first, with no filter', () => {
    assert.deepEqual(buildActivityHistoryQuery(), {
      filter: {}, sort: { createdAt: -1, _id: -1 }, page: 1, limit: DEFAULT_ACTIVITY_HISTORY_PAGE_SIZE, skip: 0,
    });
    for (const q of ['', '   ']) assert.deepEqual(buildActivityHistoryQuery({ q, field: 'staffName' }).filter, {});
  });

  await t.test('pages and limits are applied, and the limit is capped', () => {
    const query = buildActivityHistoryQuery({ page: '3', limit: '10' });
    assert.equal(query.skip, 20);
    assert.equal(buildActivityHistoryQuery({ limit: '5000' }).limit, MAX_ACTIVITY_HISTORY_PAGE_SIZE);
    for (const value of ['0', '-1', '1.5', 'abc', '', ['1', '2'], { $gt: 1 }]) {
      invalid(() => buildActivityHistoryQuery({ page: value }));
      invalid(() => buildActivityHistoryQuery({ limit: value }));
    }
  });

  await t.test('student IDs are matched exactly, never as a pattern', () => {
    assert.deepEqual(conditionOf({ q: ' 64-12345 ', field: 'studentId' }), { studentId: '64-12345' });
    assert.deepEqual(conditionOf({ q: '.*', field: 'studentId' }), { studentId: '.*' });
  });

  await t.test('staff names match case-insensitively anywhere, with regex characters escaped', () => {
    const pattern = conditionOf({ q: 'ali (TA)', field: 'staffName' }).staffName;
    assert.ok(pattern.test('Dr. Ali (ta) Hassan'));
    assert.ok(!pattern.test('Ali TA'));
    assert.ok(!conditionOf({ q: '.*', field: 'staffName' }).staffName.test('Anyone'));
  });

  await t.test('staff emails match case-insensitively, whole or from the start', () => {
    const pattern = conditionOf({ q: 'Test.Advisor@', field: 'staffEmail' }).staffEmail;
    assert.ok(pattern.test('test.advisor@guc.edu.eg'));
    assert.ok(!pattern.test('other.test.advisor@guc.edu.eg'), 'not a contains match');
    // Stored emails are lowercase: the input is lowercased and the regex is case-sensitive and
    // anchored, so an index on staffEmail can be used.
    const exact = conditionOf({ q: 'Test.Advisor@GUC.edu.eg', field: 'staffEmail' }).staffEmail;
    assert.equal(exact.flags, '', 'case-sensitive');
    assert.equal(exact.source, '^test\\.advisor@guc\\.edu\\.eg');
    assert.ok(exact.test('test.advisor@guc.edu.eg'), 'the whole address');
    assert.ok(!conditionOf({ q: 'a.b', field: 'staffEmail' }).staffEmail.test('axb@guc.edu.eg'), 'dots are literal');
  });

  await t.test('the default searches all three fields', () => {
    assert.deepEqual(Object.keys(conditionOf({ q: 'x' }).$or.reduce((all, branch) => ({ ...all, ...branch }), {})).sort(),
      ['staffEmail', 'staffName', 'studentId']);
  });

  await t.test('bad search parameters are refused', () => {
    invalid(() => buildActivityHistoryQuery({ q: ['a', 'b'] }));
    invalid(() => buildActivityHistoryQuery({ q: { $ne: '' } }));
    invalid(() => buildActivityHistoryQuery({ q: 'x'.repeat(MAX_ACTIVITY_HISTORY_SEARCH_LENGTH + 1) }));
    invalid(() => buildActivityHistoryQuery({ q: 'x', field: 'reason' }));
  });

  await t.test('entries are shaped into the DTO', () => {
    const entryId = id();
    const student = id();
    const staff = id();
    const createdAt = new Date('2026-10-01T10:00:00Z');
    assert.deepEqual(toActivityHistoryDto({
      _id: entryId, student, studentId: '64-1', action: 'Reopened', scheduleVersion: 2,
      staff, staffName: 'Ada', staffEmail: 'ada@guc.edu.eg', staffRole: 'coordinator', reason: 'Clash', createdAt,
    }), {
      id: String(entryId), student: { id: String(student), studentId: '64-1' }, action: 'Reopened', scheduleVersion: 2,
      staff: { id: String(staff), name: 'Ada', email: 'ada@guc.edu.eg', role: 'coordinator' }, reason: 'Clash', createdAt,
    });
  });
});

test('requirement 125: Coordinators and Administrators search the schedule activity history', async (t) => {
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
    app.use('/api/activity-history-search', activityHistorySearchRouter);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    async function cookieFor(user) {
      const response = await fetch(`${base}/test-session/${user._id}`, { method: 'POST' });
      return response.headers.get('set-cookie').split(';')[0];
    }
    async function search(query = '', auth) {
      const response = await fetch(`${base}/api/activity-history-search${query}`, { headers: auth ? { Cookie: auth } : {} });
      return { status: response.status, body: await response.json() };
    }
    const coordinatorCookie = await cookieFor(coordinator);
    // Every case starts with a fresh export count (the limit is checked in its own test).
    t.beforeEach(() => historyExportRateLimitStore.resetAll());

    await t.test('only Coordinators and Administrators may search', async () => {
      assert.equal((await search('')).status, 401);
      assert.equal((await search('', await cookieFor(studentUser))).status, 403);
      assert.equal((await search('', await cookieFor(advisor))).status, 403);
      assert.equal((await search('', coordinatorCookie)).status, 200);
      assert.equal((await search('', await cookieFor(admin))).status, 200);
    });

    await t.test('an empty history is an empty list, not an error', async () => {
      const { body } = await search('', coordinatorCookie);
      assert.deepEqual(body, { history: [], pagination: { page: 1, limit: DEFAULT_ACTIVITY_HISTORY_PAGE_SIZE, total: 0, totalPages: 0 } });
    });

    // Entries shaped as the history model stores them (docs/p7/ACTIVITY_HISTORY_CONTRACT.md).
    const collection = mongoose.connection.db.collection(ACTIVITY_HISTORY_SOURCE.collection);
    const entry = (studentId, staffName, staffEmail, minute, extra = {}) => ({
      student: id(), studentId, action: 'Processed', scheduleVersion: 1, staff: id(), staffName, staffEmail,
      staffRole: 'advisor', reason: null, createdAt: new Date(Date.UTC(2026, 9, 1, 10, minute)), ...extra,
    });
    await collection.insertMany([
      entry('64-12345', 'Mona Adel', 'mona.adel@guc.edu.eg', 1),
      entry('64-12345', 'Karim Fathy', 'karim.fathy@guc.edu.eg', 2, { action: 'Reopened', scheduleVersion: 2, reason: 'Timetable clash', staffRole: 'coordinator' }),
      entry('64-123456', 'Mona Samir', 'samir.mona@guc.edu.eg', 3),
      entry('58-77777', 'Omar Nabil', 'omar.nabil@guc.edu.eg', 4),
    ]);
    const studentIds = async (query) => {
      const { status, body } = await search(query, coordinatorCookie);
      assert.equal(status, 200, query);
      return body.history.map((item) => `${item.studentId ?? item.student.studentId}|${item.staff.name}`);
    };

    await t.test('student IDs match exactly, newest first', async () => {
      assert.deepEqual(await studentIds('?field=studentId&q=64-12345'), ['64-12345|Karim Fathy', '64-12345|Mona Adel']);
      assert.deepEqual(await studentIds('?field=studentId&q=64-123'), [], 'no partial match');
    });

    await t.test('staff names match case-insensitively anywhere in the name', async () => {
      assert.deepEqual(await studentIds('?field=staffName&q=mona'), ['64-123456|Mona Samir', '64-12345|Mona Adel']);
      assert.deepEqual(await studentIds('?field=staffName&q=.*'), [], 'regex input is literal');
    });

    await t.test('staff emails match case-insensitively, whole or by prefix', async () => {
      assert.deepEqual(await studentIds('?field=staffEmail&q=MONA'), ['64-12345|Mona Adel'], 'samir.mona@ is not a prefix match');
      assert.deepEqual(await studentIds('?field=staffEmail&q=Karim.Fathy%40guc.edu.eg'), ['64-12345|Karim Fathy']);
    });

    await t.test('the default searches every field', async () => {
      assert.deepEqual(await studentIds('?q=58-77777'), ['58-77777|Omar Nabil']);
      assert.deepEqual(await studentIds('?q=omar'), ['58-77777|Omar Nabil']);
    });

    await t.test('results are paginated without overlap', async () => {
      const first = await search('?limit=3', coordinatorCookie);
      const second = await search('?limit=3&page=2', coordinatorCookie);
      assert.equal(first.body.pagination.total, 4);
      assert.equal(first.body.pagination.totalPages, 2);
      const ids = [...first.body.history, ...second.body.history].map((item) => item.id);
      assert.equal(new Set(ids).size, 4);
      assert.equal(first.body.history[0].staff.name, 'Omar Nabil', 'newest first');
      assert.deepEqual(first.body.history.find((item) => item.action === 'Reopened').reason, 'Timetable clash');
    });

    await t.test('requirement 126: the displayed search is exported as CSV', async () => {
      const exportCsv = async (query = '', auth = coordinatorCookie) => {
        const response = await fetch(`${base}/api/activity-history-search/export${query}`, { headers: auth ? { Cookie: auth } : {} });
        // response.text() strips a leading BOM; decode the raw bytes and keep it.
        return { response, text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(await response.arrayBuffer()) };
      };

      const { response, text } = await exportCsv('?field=staffName&q=mona&page=2&limit=1');
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type'), /^text\/csv; charset=utf-8/);
      assert.match(response.headers.get('content-disposition'), /^attachment; filename="schedule-activity-history-\d{8}-\d{6}\.csv"$/);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.ok(text.startsWith('﻿'));
      const lines = text.slice(1).trimEnd().split('\r\n');
      assert.equal(lines[0], 'Student ID,Action,Schedule version,Staff name,Staff GUC email,Staff role,Date and time,Reopening reason');
      assert.equal(lines.length, 3, 'every match, ignoring page and limit');
      assert.ok(lines[1].startsWith('64-123456,Processed,1,Mona Samir,'), 'newest first, same order as the list');
      assert.ok(lines[2].startsWith('64-12345,Processed,1,Mona Adel,'));

      const all = await exportCsv('');
      assert.equal(all.text.slice(1).trimEnd().split('\r\n').length, 5);

      const none = await exportCsv('?q=nobody');
      assert.equal(none.response.status, 200);
      assert.equal(none.text.slice(1).trimEnd().split('\r\n').length, 1, 'just the header');

      assert.equal((await exportCsv('?field=reason&q=x')).response.status, 400);
      assert.equal((await exportCsv('', null)).response.status, 401);
      assert.equal((await exportCsv('', await cookieFor(advisor))).response.status, 403);
      assert.equal((await exportCsv('', await cookieFor(studentUser))).response.status, 403);
      assert.equal((await exportCsv('', await cookieFor(admin))).response.status, 200);
    });

    await t.test('requirement 126: unsafe values are escaped in the export', async () => {
      const unsafe = await collection.insertOne(entry('=1+1', 'Eve, "the" Tester', '@evil@guc.edu.eg', 5, { reason: '-cmd\nsecond line' }));
      const response = await fetch(`${base}/api/activity-history-search/export?field=studentId&q=%3D1%2B1`, { headers: { Cookie: coordinatorCookie } });
      const row = (await response.text()).slice(1).split('\r\n')[1];
      assert.ok(row.startsWith(`'=1+1,Processed,1,"Eve, ""the"" Tester",'@evil@guc.edu.eg,advisor,`));
      assert.ok(row.endsWith(`"'-cmd\nsecond line"`));
      await collection.deleteOne({ _id: unsafe.insertedId });
    });

    await t.test('requirement 126: an export over the row cap is refused with a clear message', async () => {
      const extra = Array.from({ length: MAX_ACTIVITY_HISTORY_EXPORT_ROWS - 3 }, (_, index) => entry('99-00000', 'Bulk Staff', 'bulk@guc.edu.eg', 0, { createdAt: new Date(Date.UTC(2025, 0, 1, 0, 0, index)) }));
      await collection.insertMany(extra);
      // 4 existing + (cap - 3) = cap + 1 entries.
      const response = await fetch(`${base}/api/activity-history-search/export`, { headers: { Cookie: coordinatorCookie } });
      assert.equal(response.status, 422);
      const body = await response.json();
      assert.match(body.error, /10,001 entries match this search, but an export can contain at most 10,000/);
      const narrowed = await fetch(`${base}/api/activity-history-search/export?field=staffName&q=mona`, { headers: { Cookie: coordinatorCookie } });
      assert.equal(narrowed.status, 200, 'a narrower search still exports');
      await collection.deleteMany({ studentId: '99-00000' });
    });

    await t.test('requirement 126: exports ignore page and limit; the list still validates them', async () => {
      const exported = await fetch(`${base}/api/activity-history-search/export?page=0&limit=abc`, { headers: { Cookie: coordinatorCookie } });
      assert.equal(exported.status, 200);
      const whole = await fetch(`${base}/api/activity-history-search/export`, { headers: { Cookie: coordinatorCookie } });
      assert.ok(Buffer.from(await exported.arrayBuffer()).equals(Buffer.from(await whole.arrayBuffer())), 'same file as without paging');
      assert.equal((await search('?page=0', coordinatorCookie)).status, 400);
      assert.equal((await search('?limit=abc', coordinatorCookie)).status, 400);
    });

    await t.test('requirement 126: exports are limited per user; the list is not', async () => {
      const exportAs = (cookie) => fetch(`${base}/api/activity-history-search/export`, { headers: { Cookie: cookie } });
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
        assert.equal((await search('', coordinatorCookie)).status, 200, 'the list is not rate-limited');
      }
    });

    await t.test('bad parameters are refused with 400 and nothing is written', async () => {
      for (const query of ['?page=0', '?limit=abc', '?field=reason&q=x', '?q=a&q=b']) {
        assert.equal((await search(query, coordinatorCookie)).status, 400, query);
      }
      const response = await fetch(`${base}/api/activity-history-search`, { method: 'POST', headers: { Cookie: coordinatorCookie } });
      assert.equal(response.status, 404);
      assert.equal(await collection.countDocuments(), 4);
    });
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await dropP7TestDatabase(databaseName);
  }
});
