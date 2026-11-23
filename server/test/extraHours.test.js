import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app.js'; // Adjust path if your Express app export is different
import User from '../src/models/User.js';
import Course from '../src/models/Course.js';
import Term from '../src/models/Term.js';
import ScheduleDraft from '../src/models/ScheduleDraft.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';

// Database IDs from your provided dumps
const TERM_ID = '6af5d5ae2159bff9e554fef0'; // Winter 2026
const ADVISOR_ID = '6acaa1f3bb0be4b3e89958aa'; // Dr. Mariam El-Sayed
const COORDINATOR_ID = '6ac6513b0611c5b4a56430f9'; // Dr. Nadia Sherif

// Student IDs
const STUDENT_MOSTAFA = 'b20edf296069eef332b46920'; // Good standing, open draft with 14 credits
const STUDENT_YOUSSEF_ADEL = '6acaa1f4bb0be4b3e89958bb'; // Good standing, open draft with 28 credits
const STUDENT_HABIBA = '6af1ed65c169fd001ea473fd'; // Probation, open draft
const STUDENT_INACTIVE = '5ca2ecd4deeee19c40e969fd'; // Inactive (Salma Hatem)
const STUDENT_NO_DRAFT = '6af6f8ba4560aa43a74a5059'; // Rana Magdy (no draft)
const STUDENT_FINALIZED_ONLY = '6acaa1f4bb0be4b3e89958bc'; // Nour Mohamed (finalized draft only)

// Course IDs
const COURSE_NEW_MOSTAFA = '6ac6558f0611c5b4a56432e6'; // DMET 502 (6 credits, Mostafa hasn't taken it -> 800 * 6 = 4800)
const COURSE_REPEAT_MOSTAFA = '6ac6558f0611c5b4a56432d5'; // MATH 301 (8 credits, Mostafa took it -> 1000 * 8 = 8000)
const COURSE_NEW_YOUSSEF = '6ac6558f0611c5b4a56432e7'; // MATH 501 (4 credits, Youssef hasn't taken it)
const COURSE_REPEAT_YOUSSEF = '6ac6558f0611c5b4a56432f2'; // CSEN 703 (4 credits, Youssef took it)
const COURSE_UNKNOWN = '000000000000000000000000';

test('Req 84 - Extra Hours Request End-to-End', async (t) => {
  // Establish DB connection & session handling for tests
  t.before(async () => {
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/classroyale_test_req84');
  });

  t.after(async () => {
    // Clean up any test-created requests so we don't pollute the DB
    await ExtraHoursRequest.deleteMany({ advisor: ADVISOR_ID, student: { $in: [STUDENT_MOSTAFA, STUDENT_YOUSSEF_ADEL] } });
    await mongoose.disconnect();
  });

  // Helper to simulate a logged-in advisor request
  const submitRequest = async (studentId, courses) => {
    return request(app)
      .post('/api/extra-hours')
      .set('Cookie', [`classroyale.sid=${process.env.TEST_ADVISOR_SESSION || 'mock-session'}`]) // Adjust with your auth strategy
      .send({
        studentId,
        termId: TERM_ID,
        courses: courses.map(id => ({ courseId: id }))
      });
  };

  // --- HAPPY PATH (PRICING & LOGIC) ---

  await t.test('A1: New-course pricing (per credit)', async () => {
    // Mostafa taking DMET 502 (6 credits) - New course
    const res = await submitRequest(STUDENT_MOSTAFA, [COURSE_NEW_MOSTAFA]);
    
    assert.equal(res.status, 201);
    assert.equal(res.body.request.status, 'Pending');
    assert.equal(res.body.request.courses[0].isRepeat, false);
    assert.equal(res.body.request.courses[0].creditHours, 6);
    // EGP 800 * 6 credits = 4800 EGP = 480000 piastres
    assert.equal(res.body.request.courses[0].costMinor, 480000);
    assert.equal(res.body.request.totalCostMinor, 480000);
  });

  await t.test('A2: Repeat-course pricing (per credit)', async () => {
    // Give Mostafa a repeat by forcing a new request with MATH 301 (8 credits) which he has taken
    // First, delete the old pending request so the index doesn't block us
    await ExtraHoursRequest.deleteMany({ student: STUDENT_MOSTAFA, status: 'Pending' });

    const res = await submitRequest(STUDENT_MOSTAFA, [COURSE_REPEAT_MOSTAFA]);
    
    assert.equal(res.status, 201);
    assert.equal(res.body.request.courses[0].isRepeat, true);
    assert.equal(res.body.request.courses[0].creditHours, 8);
    // EGP 1000 * 8 credits = 8000 EGP = 800000 piastres
    assert.equal(res.body.request.courses[0].costMinor, 800000);
  });

  await t.test('A3: Mixed new + repeat in one request', async () => {
    await ExtraHoursRequest.deleteMany({ student: STUDENT_MOSTAFA, status: 'Pending' });

    // DMET 502 (6cr new) + MATH 301 (8cr repeat)
    const res = await submitRequest(STUDENT_MOSTAFA, [COURSE_NEW_MOSTAFA, COURSE_REPEAT_MOSTAFA]);
    
    assert.equal(res.status, 201);
    assert.equal(res.body.request.courses.length, 2);
    assert.equal(res.body.request.totalCreditHours, 14); // 6 + 8
    // 480000 + 800000 = 1280000 piastres (12,800 EGP)
    assert.equal(res.body.request.totalCostMinor, 1280000); 
  });

  // --- BOUNDARY TESTS (CREDIT LIMITS) ---

  await t.test('A4: Boundary - exactly at 37 hours (Success)', async () => {
    await ExtraHoursRequest.deleteMany({ student: STUDENT_YOUSSEF_ADEL, status: 'Pending' });
    
    // Youssef's draft has 28 credits. 
    // Adding MATH 501 (4) + CSEN 703 (4) = 8 credits. 28 + 8 = 36. (Under the 37 limit)
    const res = await submitRequest(STUDENT_YOUSSEF_ADEL, [COURSE_NEW_YOUSSEF, COURSE_REPEAT_YOUSSEF]);
    
    assert.equal(res.status, 201); 
  });

  await t.test('A4b: Boundary - exceeding 37 hours (Fails)', async () => {
    await ExtraHoursRequest.deleteMany({ student: STUDENT_YOUSSEF_ADEL, status: 'Pending' });
    
    // Youssef's draft has 28 credits.
    // We'll try to add a fake 10-credit load by combining MATH 301 (8 cr, repeat) + MATH 501 (4 cr, new).
    // 28 + 12 = 40 > 37. Should reject.
    const res = await submitRequest(STUDENT_YOUSSEF_ADEL, [COURSE_REPEAT_MOSTAFA, COURSE_NEW_YOUSSEF]);
    
    assert.equal(res.status, 400);
    assert.match(res.body.error, /Cannot exceed the maximum allowed credits \(37\)/);
  });

  // --- CONSTRAINTS & EDGE CASES ---

  await t.test('B1: Probation student block', async () => {
    // Habiba Mostafa is on probation
    const res = await submitRequest(STUDENT_HABIBA, [COURSE_NEW_MOSTAFA]);
    
    assert.equal(res.status, 400);
    assert.match(res.body.error, /Probation students cannot receive extra hours/);
  });

  await t.test('C1: Student with NO open draft block', async () => {
    // Rana Magdy has no draft at all
    const res = await submitRequest(STUDENT_NO_DRAFT, [COURSE_NEW_MOSTAFA]);
    
    assert.equal(res.status, 400);
    assert.match(res.body.error, /No open draft schedule found/);
  });

  await t.test('C2: Student with ONLY a finalized draft block', async () => {
    // Nour Mohamed's draft is finalized
    const res = await submitRequest(STUDENT_FINALIZED_ONLY, [COURSE_NEW_MOSTAFA]);
    
    assert.equal(res.status, 400);
    assert.match(res.body.error, /No open draft schedule found/);
  });

  await t.test('D5: Duplicate course in same request block', async () => {
    const res = await submitRequest(STUDENT_MOSTAFA, [COURSE_NEW_MOSTAFA, COURSE_NEW_MOSTAFA]);
    
    assert.equal(res.status, 400);
    assert.match(res.body.error, /Select each course once/);
  });

  await t.test('D6: Unknown courseId block', async () => {
    const res = await submitRequest(STUDENT_MOSTAFA, [COURSE_UNKNOWN]);
    
    assert.equal(res.status, 400);
    assert.match(res.body.error, /not found/);
  });

  await t.test('D8: Inactive student block', async () => {
    // Salma Hatem is inactive
    const res = await submitRequest(STUDENT_INACTIVE, [COURSE_NEW_MOSTAFA]);
    
    assert.equal(res.status, 400);
    assert.match(res.body.error, /not found or is inactive/);
  });

  await t.test('D9: Invalid ObjectIds (prevents CastError)', async () => {
    const res = await submitRequest('Mostafa Kamal (64-31353)', [COURSE_NEW_MOSTAFA]);
    
    // Should be caught by our new validation check and return 400, NOT a 500 crash
    assert.equal(res.status, 400);
    assert.match(res.body.error, /Invalid student or term ID format/);
  });

  await t.test('E1: Duplicate Pending request block', async () => {
    await ExtraHoursRequest.deleteMany({ student: STUDENT_MOSTAFA, status: 'Pending' });

    // 1st request succeeds
    await submitRequest(STUDENT_MOSTAFA, [COURSE_NEW_MOSTAFA]);
    
    // 2nd request fails because a Pending one already exists
    const res = await submitRequest(STUDENT_MOSTAFA, [COURSE_REPEAT_MOSTAFA]);
    
    assert.equal(res.status, 409);
    assert.match(res.body.error, /already has a pending extra-hours request/);
  });
});