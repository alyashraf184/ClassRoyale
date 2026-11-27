// Repairs the database in place and fills it with coherent test data for every requirement.
// Dry run by default; pass --apply to write. A JSON backup of every collection is written to
// server/seed-backups/<timestamp>/ before anything changes. Re-runnable: existing documents
// keep their _id and are updated; seeded documents use deterministic ids.
//
//   npm run seed:test-data            # dry run: prints what would change
//   npm run seed:test-data -- --apply # back up, write, verify, regenerate docs/TEST_ACCOUNTS.md
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import '../config/loadEnvironment.js';
import { connectDatabase } from '../config/database.js';
import User from '../models/User.js';
import Term from '../models/Term.js';
import Course from '../models/Course.js';
import CourseOffering from '../models/CourseOffering.js';
import StandardScheduleTemplate from '../models/StandardScheduleTemplate.js';
import AcademicRecord from '../models/AcademicRecord.js';
import AcademicStanding from '../models/AcademicStanding.js';
import AdvisorMembership from '../models/AdvisorMembership.js';
import ScheduleDraft from '../models/ScheduleDraft.js';
import SchedulingPreference from '../models/SchedulingPreference.js';
import SlotChangeRequest from '../models/SlotChangeRequest.js';
import SwapRequest from '../models/SwapRequest.js';
import GraduationPlan from '../models/GraduationPlan.js';
import ExitExamRequest from '../models/ExitExamRequest.js';
import MandatoryCourseRemovalRequest from '../models/MandatoryCourseRemovalRequest.js';
import MandatoryCourseRemoval from '../models/MandatoryCourseRemoval.js';
import AdvisingRequest from '../models/AdvisingRequest.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import { FINAL_YEAR_FROM_SEMESTER, MAX_EXTRA_HOURS, MAX_TOTAL_HOURS } from '../services/extraHoursService.js';
import Notification from '../models/Notification.js';
import WalletTransaction from '../models/WalletTransaction.js';
import { validateTermInput } from '../validation/termValidation.js';
import { validateTemplateCourses, buildProcessedSchedule } from '../services/standardScheduleService.js';
import { assessDraft } from '../services/draftReviewService.js';
import { calculateCreditHourAllowance } from '../services/advisingStudentOverview.js';
import { buildAcademicHistory } from '../services/academicHistoryService.js';
import { evaluatePlanAssignments } from '../validation/graduationPlanValidation.js';
import { postWalletTransaction } from '../services/walletService.js';
import { deriveBlockingStep } from '../utils/workflowStatus.js';
import { studyGroupsCoveringTemplates } from '../utils/studyGroups.js';
import { snapshotGroup } from '../services/scheduleMeetings.js';
import { ACTIVITY_HISTORY_SOURCE } from '../services/activityHistorySources.js';
import { P6_COLLECTIONS } from '../services/financialRecordSources.js';
import { CURRICULUM, JUNK_COURSE_CODES, planSemester } from './testData/curriculum.js';
import { TERMS, SCHEDULING_TERM, DISCARDED_TERM_IDS, REPOINTED_TERM_IDS, termByName } from './testData/terms.js';
import { STAFF, NORMAL_STUDENTS, ADVISING_STUDENTS, ALL_PEOPLE, personByKey, studentIdFor } from './testData/people.js';
import { generateHistory, currentRecords, isPassed, HISTORY } from './testData/history.js';
import { combineReasons, deriveAcademicStatus } from '../services/advisingReasonsService.js';
import { SCENARIOS, expectedStatus, REPEAT_RATE_MINOR, NEW_RATE_MINOR } from './testData/scenarios.js';
import {
  buildOfferings, cohortSelections, distribute, fitCourses, scheduleCourse, groupOf, clashes, offeringGroupFor, COHORT_GROUPS,
} from './testData/timetable.js';
import { oid, id, daysAgo, putDocument, backupCollections, assert } from './testData/util.js';
import { verifySeed } from './testData/verify.js';
import { writeAccountsDoc } from './testData/accountsDoc.js';

export const TEST_PASSWORD = process.env.SEED_PASSWORD ?? 'DevTestPass123!';
const APPLY = process.argv.includes('--apply');
const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const UNPUBLISHED_OFFERINGS = ['ELEC 905', 'DMET 904'];

const log = (...parts) => console.log(...parts);
const toDateInput = (value) => new Date(value).toISOString().slice(0, 10);

async function main() {

  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to seed test data in production.');
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not set.');
  await connectDatabase(process.env.MONGODB_URI);
  const db = mongoose.connection.db;
  const now = new Date();
  log(`Database: ${db.databaseName}. Mode: ${APPLY ? 'APPLY' : 'dry run (pass --apply to write)'}.`);

  await preflight(db);
  if (!APPLY) {
    await printDryRun(db);
    return;
  }

  const backupDir = path.join(SERVER_ROOT, 'seed-backups', now.toISOString().replace(/[:.]/g, '-'));
  log(`Backed up ${await backupCollections(db, backupDir)} collections to ${backupDir}`);

  await migrateMajors(db);
  const terms = await seedTerms(now);
  const courses = await seedCatalogue(db, now);
  const passwordHash = await bcrypt.hash(TEST_PASSWORD, 12);
  const histories = buildHistories(courses, now);
  await seedUsers(passwordHash, histories, now);
  await seedMemberships(now);
  const offerings = await seedOfferings(db, terms, courses, now);
  const templates = await seedTemplates(terms, offerings, now);
  await syncStudyGroups(db);
  await clearStudentData(db);
  await writeHistories(histories, now);
  const state = { now, terms, courses, offerings, templates, histories, processed: new Map(), drafts: new Map(), expected: new Map() };
  await seedNormalStudents(state);
  await seedAdvisingStudents(state);
  await seedRequests(state);
  await seedNotifications(state);
  await seedWallets(state);
  await recomputeCapacities(state);
  await certifyDrafts(state);
  await writeStatuses(state);
  const report = await verifySeed(state);
  await writeAccountsDoc({ state, report, password: TEST_PASSWORD, root: path.resolve(SERVER_ROOT, '..') });
  log('Seed complete. Login sheet written to docs/TEST_ACCOUNTS.md.');
}

// ---------------------------------------------------------------- preflight & dry run

async function preflight(db) {
  const users = db.collection('users');
  const managedIds = ALL_PEOPLE.map((person) => person._id);
  const emails = ALL_PEOPLE.map((person) => person.email);
  assert(new Set(emails).size === emails.length, 'two seeded accounts share an email.');
  const clash = await users.findOne({ email: { $in: emails }, _id: { $nin: managedIds } });
  assert(!clash, `an unmanaged account already uses ${clash?.email}.`);
  const otherTerms = await db.collection('terms').find({ _id: { $nin: TERMS.map((term) => term._id) } }).toArray();
  for (const term of otherTerms) {
    const overlapping = TERMS.find((seeded) => new Date(`${seeded.termStart}T00:00:00Z`) <= term.termEnd
      && term.termStart <= new Date(`${seeded.termEnd}T00:00:00Z`));
    assert(!overlapping || overlapping.name === term.name, `existing term ${term.name} overlaps seeded ${overlapping?.name}.`);
  }
}

async function printDryRun(db) {
  const count = (name, filter = {}) => db.collection(name).countDocuments(filter);
  const existingUsers = await count('users', { _id: { $in: ALL_PEOPLE.map((person) => person._id) } });
  log(`Users: ${ALL_PEOPLE.length} managed (${existingUsers} existing renamed/updated, ${ALL_PEOPLE.length - existingUsers} new); every password set to the test password.`);
  log(`Terms: ${TERMS.length} upserted (${TERMS.map((term) => term.name).join(', ')}).`);
  log(`Courses: ${CURRICULUM.length} curriculum courses upserted; ${await count('courses', { code: { $in: JUNK_COURSE_CODES } })} junk courses removed.`);
  log(`Offerings on discarded term: ${await count('courseofferings', { term: { $in: DISCARDED_TERM_IDS.map((value) => new mongoose.Types.ObjectId(value)) } })} removed.`);
  log(`Winter 2026: ${CURRICULUM.filter((entry) => entry.offeringSeasons.includes('Winter')).length} offerings rebuilt with distinct CSEN/DMET groups; standard templates rebuilt.`);
  for (const name of ['academic_records', 'academic_standings', 'schedule_drafts', 'scheduling_preferences', 'slot_change_requests',
    'schedule_swap_requests', 'graduation_plans', 'exit_exam_requests', 'mandatory_course_removal_requests', 'mandatory_course_removals',
    'advising_requests', 'extra_hours_requests', 'notifications']) {
    log(`  ${name}: ${await count(name)} existing documents for managed students replaced by generated data.`);
  }
  log('Nothing was written. Re-run with --apply.');
}

// ---------------------------------------------------------------- majors, terms, catalogue

async function migrateMajors(db) {
  await db.collection('users').updateMany({ 'studentProfile.major': 'MET' }, { $set: { 'studentProfile.major': 'CSEN' } });
  await db.collection('courses').updateMany({ faculty: 'MET' }, { $set: { faculty: 'CSEN' } });
  await db.collection('courseofferings').updateMany({ eligibleMajors: 'MET' }, { $set: { 'eligibleMajors.$[major]': 'CSEN' } },
    { arrayFilters: [{ major: 'MET' }] });
  await db.collection('standard_schedule_templates').updateMany({ major: 'MET' }, { $set: { major: 'CSEN' } });
  log('Migrated MET to CSEN in users, courses, offerings and templates.');
}

async function seedTerms(now) {
  const terms = new Map();
  for (const term of TERMS) {
    const { fieldErrors, value } = validateTermInput(term);
    assert(!Object.keys(fieldErrors).length, `term ${term.name}: ${JSON.stringify(fieldErrors)}`);
    const existing = await Term.collection.findOne({ $or: [{ _id: term._id }, { name: term.name }] });
    const _id = existing?._id ?? term._id;
    if (existing && String(existing._id) !== String(term._id)) term._id = _id;
    const doc = await putDocument(Term, { _id, ...value, name: term.name, createdAt: existing?.createdAt ?? now, updatedAt: now });
    terms.set(term.name, doc);
  }
  // Standings that pointed at deleted test terms move to the real Spring 2026 / Summer 2026 terms.
  await AcademicStanding.collection.deleteMany({ term: { $in: REPOINTED_TERM_IDS.map((value) => new mongoose.Types.ObjectId(value)) } });
  log(`Upserted ${terms.size} terms; ${SCHEDULING_TERM} re-dated to start ${toDateInput(terms.get(SCHEDULING_TERM).termStart)}.`);
  return terms;
}

async function seedCatalogue(db, now) {
  const courses = new Map();
  for (const entry of CURRICULUM) {
    const existing = await Course.collection.findOne({ code: entry.code });
    const doc = await putDocument(Course, {
      _id: existing?._id ?? oid(`course:${entry.code}`), code: entry.code, name: entry.name, creditHours: entry.creditHours,
      type: entry.type, faculty: entry.faculty, majors: entry.majors, recommendedSemester: entry.recommendedSemester,
      offeringSeasons: entry.offeringSeasons, prerequisites: entry.prerequisites,
      createdAt: existing?.createdAt ?? now, updatedAt: now,
    });
    courses.set(entry.code, doc);
  }
  const junk = await Course.collection.find({ code: { $in: JUNK_COURSE_CODES } }).toArray();
  const junkIds = junk.map((course) => course._id);
  const junkOfferings = await CourseOffering.collection.find({ course: { $in: junkIds } }).project({ _id: 1 }).toArray();
  await StandardScheduleTemplate.collection.updateMany({}, { $pull: { courses: { courseOffering: { $in: junkOfferings.map((item) => item._id) } } } });
  await CourseOffering.collection.deleteMany({ course: { $in: junkIds } });
  await AcademicRecord.collection.deleteMany({ course: { $in: junkIds } });
  await Course.collection.deleteMany({ _id: { $in: junkIds } });
  const others = await Course.collection.find({ code: { $nin: CURRICULUM.map((entry) => entry.code) } }).project({ code: 1 }).toArray();
  if (others.length) log(`Note: courses outside the curriculum were left unchanged: ${others.map((course) => course.code).join(', ')}`);
  log(`Upserted ${courses.size} courses; removed ${junk.length} junk courses and ${junkOfferings.length} of their offerings.`);
  return courses;
}

// ---------------------------------------------------------------- people

function buildHistories(courses, now) {
  const courseIds = new Map([...courses.entries()].map(([code, doc]) => [code, doc._id]));
  return new Map([...NORMAL_STUDENTS, ...ADVISING_STUDENTS].map((entry) => [entry.key, generateHistory(entry, courseIds, { now })]));
}

const latestStanding = (history) => history.standings.at(-1)?.standing ?? 'Good standing';

async function seedUsers(passwordHash, histories, now) {
  const managed = ALL_PEOPLE.map((person) => person._id);
  // Free every managed email and student ID first so renames never collide with each other.
  await User.collection.updateMany({ _id: { $in: managed } }, [
    { $set: { email: { $concat: ['seed-rename-', { $toString: '$_id' }, '@invalid.local'] } } },
    { $unset: 'studentProfile.studentId' },
  ]);
  const term = termByName(SCHEDULING_TERM);
  let studentIndex = 0;
  for (const person of ALL_PEOPLE) {
    const existing = await User.collection.findOne({ _id: person._id });
    const data = {
      _id: person._id, fullName: person.fullName, email: person.email, passwordHash, role: person.role, isActive: person.isActive,
      advisorAssignmentVersion: 0, advisorAssignmentHistory: [],
      createdAt: existing?.createdAt ?? daysAgo(now, 120), updatedAt: now,
    };
    if (person.semester) {
      const history = histories.get(person.key);
      const scenario = SCENARIOS[person.scenario];
      const advisor = person.advisor ? personByKey.get(person.advisor) : null;
      const former = person.formerAdvisor ? personByKey.get(person.formerAdvisor) : null;
      const coordinator = personByKey.get('nadia');
      const snapshot = (entry) => entry ? { id: entry._id, fullName: entry.fullName, email: entry.email } : null;
      const assignments = [];
      if (former) assignments.push({ previousAdvisor: { id: null }, assignedAdvisor: snapshot(former), performedAt: daysAgo(now, 400) });
      if (advisor) assignments.push({ previousAdvisor: former ? snapshot(former) : { id: null }, assignedAdvisor: snapshot(advisor), performedAt: daysAgo(now, former ? 40 : 300) });
      data.advisorAssignmentHistory = person.role === 'advising_student' ? assignments.map((entry) => ({
        ...entry, performedBy: { ...snapshot(coordinator), role: 'coordinator' },
      })) : [];
      data.advisorAssignmentVersion = data.advisorAssignmentHistory.length;
      data.studentProfile = {
        studentId: studentIdFor(person, studentIndex += 1, HISTORY[person.scenario]?.transferCredits ?? 0),
        studentType: person.role === 'normal_student' ? 'Normal Student' : 'Advising Student',
        major: person.major,
        currentSemester: `Semester ${person.semester}`,
        academicStanding: latestStanding(history),
        // Recorded reasons (transfer, undeclared major) come from the scenario; the rest are
        // recalculated from the generated history exactly as the application does.
        ...(person.role === 'advising_student' ? {
          advisingReasons: combineReasons(scenario.reasons, deriveAcademicStatus(history.records).reasons), assignedAdvisor: advisor?._id,
        } : {}),
        standardScheduleGroup: null,
        // The enrolled term lets advising students submit preferences and slot changes.
        processedSchedule: { processedAt: null, templateId: null, term: person.role === 'advising_student' ? term._id : null, groupNumber: null, courses: [] },
      };
    }
    await putDocument(User, data);
  }
  log(`Upserted ${ALL_PEOPLE.length} users (renamed in place; one shared test password).`);
}

async function seedMemberships(now) {
  const coordinator = personByKey.get('nadia');
  const memberIds = new Set(STAFF.filter((person) => person.member).map((person) => id(person._id)));
  const email = (person, at) => ({ recipient: person.email, fullName: person.fullName, status: 'sent', attempts: 1, sentAt: at });
  for (const person of STAFF.filter((entry) => entry.role === 'advisor' || entry.role === 'teaching_assistant')) {
    const membership = await AdvisorMembership.collection.findOne({ advisor: person._id });
    const wanted = person.member ? 'active' : person.removed ? 'removed' : null;
    if (!wanted) {
      // Only listed advisors are in the advising system; anyone else is removed, keeping history.
      if (membership?.status === 'active') {
        await AdvisorMembership.collection.updateOne({ _id: membership._id }, {
          $set: { status: 'removed', updatedAt: now },
          $push: { history: { _id: new mongoose.Types.ObjectId(), action: 'removed', performedBy: coordinator._id, performedAt: daysAgo(now, 30), email: email(person, daysAgo(now, 30)) } },
        });
      }
      continue;
    }
    const history = membership?.history?.length ? membership.history : [
      { _id: oid(`membership:${person.key}:added`), action: 'added', performedBy: coordinator._id, performedAt: daysAgo(now, 420), email: email(person, daysAgo(now, 420)) },
    ];
    if (wanted === 'removed' && history.at(-1)?.action !== 'removed') {
      history.push({ _id: oid(`membership:${person.key}:removed`), action: 'removed', performedBy: coordinator._id, performedAt: daysAgo(now, 40), email: email(person, daysAgo(now, 40)) });
    }
    if (wanted === 'active' && history.at(-1)?.action !== 'added') {
      history.push({ _id: new mongoose.Types.ObjectId(), action: 'added', performedBy: coordinator._id, performedAt: daysAgo(now, 60), email: email(person, daysAgo(now, 60)) });
    }
    const removedStudentAssignments = wanted === 'removed'
      ? ADVISING_STUDENTS.filter((entry) => entry.formerAdvisor === person.key).map((entry) => ({ student: entry._id, advisorAssignmentVersion: 1 }))
      : [];
    await putDocument(AdvisorMembership, {
      _id: membership?._id ?? oid(`membership:${person.key}`), advisor: person._id, status: wanted, history, removedStudentAssignments,
      createdAt: membership?.createdAt ?? daysAgo(now, 420), updatedAt: now,
    });
  }
  assert(memberIds.size >= 5, 'at least five active advisors are required.');
  log(`Advisor memberships: ${memberIds.size} active, removed ones kept with their history.`);
}

// ---------------------------------------------------------------- offerings & templates

async function seedOfferings(db, terms, courses, now) {
  const term = terms.get(SCHEDULING_TERM);
  await CourseOffering.collection.deleteMany({ term: { $in: DISCARDED_TERM_IDS.map((value) => new mongoose.Types.ObjectId(value)) } });
  await SchedulingPreference.collection.deleteMany({ term: { $in: DISCARDED_TERM_IDS.map((value) => new mongoose.Types.ObjectId(value)) } });
  // Past-term offerings are history: nobody is assigned to them any more.
  await CourseOffering.collection.updateMany({ term: { $ne: term._id } }, { $set: { 'groups.$[].assignedCount': 0 } });

  const existing = await CourseOffering.collection.find({ term: term._id }).toArray();
  const codeById = new Map([...courses.values()].map((course) => [id(course._id), course.code]));
  const existingIds = new Map(existing.filter((offering) => codeById.has(id(offering.course))).map((offering) => [codeById.get(id(offering.course)), offering._id]));
  const instructors = STAFF.filter((person) => person.role === 'teaching_assistant' || person.member).map((person) => person.email);
  const offerings = buildOfferings({
    termId: term._id, courseIds: new Map([...courses.entries()].map(([code, doc]) => [code, doc._id])),
    existingIds, instructors, unpublished: UNPUBLISHED_OFFERINGS,
  });
  const cohorts = cohortSelections(offerings);
  distribute(offerings, cohorts);
  const keep = new Set(offerings.map((offering) => id(offering._id)));
  const stale = existing.filter((offering) => !keep.has(id(offering._id)));
  await CourseOffering.collection.deleteMany({ _id: { $in: stale.map((offering) => offering._id) } });
  for (const offering of offerings) {
    const { courseCode: _code, cohortOffering: _cohort, ...data } = offering;
    const previous = existing.find((item) => id(item._id) === id(offering._id));
    await putDocument(CourseOffering, { ...data, createdAt: previous?.createdAt ?? daysAgo(now, 45), updatedAt: daysAgo(now, 20) });
  }
  log(`Winter 2026: ${offerings.length} offerings timetabled (${stale.length} stale removed), ${offerings.filter((item) => !item.isPublished).length} unpublished.`);
  return { list: offerings, byCode: new Map(offerings.map((offering) => [offering.courseCode, offering])), cohorts };
}

// Every term's study groups cover the groups its templates use (requirements 28-30).
async function syncStudyGroups(db) {
  const templates = await db.collection('standard_schedule_templates').find().project({ term: 1, major: 1, semester: 1, studyGroup: 1 }).toArray();
  for (const term of await db.collection('terms').find().toArray()) {
    const studyGroups = studyGroupsCoveringTemplates(term.studyGroups ?? [], templates.filter((item) => String(item.term) === String(term._id)));
    await db.collection('terms').updateOne({ _id: term._id }, { $set: { studyGroups } });
  }
  log('Study groups set on every term, covering their standard schedule templates.');
}

async function seedTemplates(terms, offerings, now) {
  const term = terms.get(SCHEDULING_TERM);
  const templates = new Map();
  const wanted = offerings.cohorts.filter((cohort) => !(cohort.major === 'CSEN' && cohort.semester === 7 && cohort.studyGroup !== '1')
    && !(cohort.semester === 9) && !(cohort.major === 'DMET' && cohort.semester === 7 && cohort.studyGroup !== '1'));
  const existing = await StandardScheduleTemplate.collection.find({ term: term._id }).toArray();
  for (const cohort of wanted) {
    const key = `${cohort.major}:${cohort.semester}:${cohort.studyGroup}`;
    const previous = existing.find((item) => item.major === cohort.major && item.semester === cohort.semester && item.studyGroup === cohort.studyGroup);
    const courses = cohort.courses.map((offering) => {
      const pick = (type) => (groupOf(offering, type, cohort.groupNumber) ? cohort.groupNumber : null);
      return { courseOffering: offering._id, lectureGroup: pick('Lecture'), tutorialGroup: pick('Tutorial'), labGroup: pick('Lab') };
    });
    const doc = await putDocument(StandardScheduleTemplate, {
      _id: previous?._id ?? oid(`template:${term.name}:${key}`), term: term._id, major: cohort.major, semester: cohort.semester,
      studyGroup: cohort.studyGroup, isPublished: !(cohort.major === 'DMET' && cohort.semester === 7), courses,
      createdAt: previous?.createdAt ?? daysAgo(now, 40), updatedAt: daysAgo(now, 18),
    });
    templates.set(key, doc);
  }
  const keep = new Set([...templates.values()].map((template) => id(template._id)));
  await StandardScheduleTemplate.collection.deleteMany({ term: term._id, _id: { $nin: [...keep].map((value) => new mongoose.Types.ObjectId(value)) } });
  log(`Winter 2026: ${templates.size} standard schedule templates (DMET 7 unpublished).`);
  return templates;
}

// ---------------------------------------------------------------- per-student data

const STUDENT_COLLECTIONS = [
  ['academic_records', 'student'], ['academic_standings', 'student'], ['schedule_drafts', 'student'], ['scheduling_preferences', 'student'],
  ['slot_change_requests', 'student'], ['schedule_swap_requests', 'student'], ['graduation_plans', 'student'], ['exit_exam_requests', 'student'],
  ['mandatory_course_removal_requests', 'student'], ['mandatory_course_removals', 'student'], ['advising_requests', 'student'],
  ['extra_hours_requests', 'student'], [P6_COLLECTIONS.payments, 'student'], [P6_COLLECTIONS.deferredCharges, 'student'],
  [ACTIVITY_HISTORY_SOURCE.collection, 'student'], ['notifications', 'userId'],
];

async function clearStudentData(db) {
  const userIds = (await db.collection('users').find().project({ _id: 1 }).toArray()).map((user) => user._id);
  const managed = ALL_PEOPLE.map((person) => person._id);
  for (const [name, field] of STUDENT_COLLECTIONS) {
    // Managed students' data is regenerated; documents of users that no longer exist are orphans.
    // Wallet notifications belong to the append-only wallet history, which is never re-posted.
    const keep = name === 'notifications' ? { eventKey: { $not: /^wallet:/ } } : {};
    const result = await db.collection(name).deleteMany({ ...keep, $or: [{ [field]: { $in: managed } }, { [field]: { $nin: userIds } }] });
    if (result.deletedCount) log(`  cleared ${result.deletedCount} ${name}`);
  }
}

async function writeHistories(histories, now) {
  let records = 0;
  let standings = 0;
  for (const history of histories.values()) {
    for (const record of history.records) { await putDocument(AcademicRecord, record, { now }); records += 1; }
    for (const standing of history.standings) {
      const { termName: _name, ...data } = standing;
      await putDocument(AcademicStanding, data, { now }); standings += 1;
    }
  }
  log(`Academic history: ${records} records and ${standings} standings across past terms.`);
}

async function seedNormalStudents(state) {
  const { now, terms } = state;
  const term = terms.get(SCHEDULING_TERM);
  for (const entry of NORMAL_STUDENTS) {
    if (!entry.group) continue;
    const template = state.templates.get(`${entry.major}:${entry.semester}:${entry.group}`);
    assert(template?.isPublished, `${entry.fullName} needs a published ${entry.major} ${entry.semester} template.`);
    const resolved = await validateTemplateCourses(template.courses, term._id);
    const processed = {
      processedAt: daysAgo(now, 15), templateId: template._id, term: term._id, groupNumber: template.studyGroup,
      courses: buildProcessedSchedule(template, resolved),
    };
    state.processed.set(entry.key, processed);
    await User.collection.updateOne({ _id: entry._id }, { $set: { 'studentProfile.processedSchedule': processed, 'studentProfile.standardScheduleGroup': template._id } });
    for (const record of currentRecords(entry, processed.courses)) await putDocument(AcademicRecord, record, { now });
    state.expected.set(entry.key, 'Schedule Assigned');
  }
  // Normal students without a study group have no schedule yet.
  for (const entry of NORMAL_STUDENTS) if (!state.expected.has(entry.key)) state.expected.set(entry.key, 'Not Assigned');
  log(`Normal students: ${state.processed.size} processed schedules built from their templates.`);
}

// Courses a student may take this term: in-season programme courses for their semester whose
// prerequisites are passed, plus failed or unattended courses that are offered now.
function draftRequests(entry, state, scenario) {
  const history = state.histories.get(entry.key);
  const records = history.records;
  const removed = new Set((scenario.removals ?? []).filter((item) => item.status === 'approved').map((item) => item.code));
  const exitExam = scenario.exitExam?.status === 'approved' ? scenario.exitExam.code : null;
  const prerequisitesMet = (code) => CURRICULUM.find((item) => item.code === code).prerequisites.every((prerequisite) => isPassed(records, prerequisite));
  const offered = (code) => {
    const offering = state.offerings.byCode.get(code);
    return offering?.isPublished && offering.eligibleSemesters.includes(entry.semester) ? offering : null;
  };
  const mandatory = [...new Set(records.filter((record) => (record.status === 'unattended' || (record.status === 'completed' && record.grade > 4))
    && !isPassed(records, record.courseCode)).map((record) => record.courseCode))]
    .filter((code) => !removed.has(code) && code !== exitExam && offered(code) && prerequisitesMet(code));
  let electives = 0;
  const regular = CURRICULUM.filter((item) => item.majors.includes(entry.major) && planSemester(item, entry.major) === entry.semester)
    .map((item) => item.code)
    .filter((code) => offered(code) && !isPassed(records, code) && prerequisitesMet(code) && !mandatory.includes(code))
    .filter((code) => (code.startsWith('ELEC') ? (electives += 1) <= 2 : true));
  const allowance = calculateCreditHourAllowance(`Semester ${entry.semester}`, history.gpa ?? null).allowedHours ?? 34;
  const toRequest = (code) => ({ offering: state.offerings.byCode.get(code), courseDoc: state.courses.get(code) });
  return { mandatory: mandatory.map(toRequest), regular: regular.map(toRequest), allowance };
}

function cohortPreference(entry) {
  const count = COHORT_GROUPS[entry.major][entry.semester] ?? 1;
  const studyGroup = (parseInt(id(entry._id).slice(-4), 16) % count) + 1;
  return offeringGroupFor(entry.major, studyGroup);
}

function composeDraft(entry, state, scenario) {
  const { mandatory, regular, allowance } = draftRequests(entry, state, scenario);
  const preferred = [cohortPreference(entry)];
  const fitted = fitCourses(mandatory, { preferred });
  let hours = fitted.courses.reduce((sum, course) => sum + course.creditHours, 0);
  const leftover = [];
  if (scenario.draft !== 'mandatoryOnly') {
    for (const request of regular) {
      if (hours + request.courseDoc.creditHours > allowance) { leftover.push(request); continue; }
      const next = fitCourses([request], { preferred });
      const candidate = next.courses[0];
      if (candidate && !clashes([...fitted.courses, candidate])) { fitted.courses.push(candidate); hours += candidate.creditHours; }
      else {
        const refit = fitCourses([...fitted.courses.map((course) => ({ offering: state.offerings.byCode.get(course.courseCode), courseDoc: state.courses.get(course.courseCode) })), request], { preferred });
        if (!refit.skipped.length) { fitted.courses = refit.courses; hours += request.courseDoc.creditHours; } else leftover.push(request);
      }
    }
  }
  return { courses: fitted.courses, mandatoryCodes: mandatory.map((request) => request.courseDoc.code), leftover, allowance };
}

async function seedAdvisingStudents(state) {
  const { now, terms } = state;
  const term = terms.get(SCHEDULING_TERM);
  for (const entry of ADVISING_STUDENTS) {
    const scenario = SCENARIOS[entry.scenario];
    state.expected.set(entry.key, expectedStatus(scenario));
    if (!scenario.draft) continue;
    const composed = composeDraft(entry, state, scenario);
    // Approved and settled extra hours activate the extra course (requirements 91, 92).
    const extra = scenario.extraHours;
    // Requirement 83 as enforced by extraHoursService: never above 34 hours in total, and at most
    // 3 extra hours (the course's full hours) outside semesters 9 and 10.
    const draftHours = composed.courses.reduce((sum, course) => sum + course.creditHours, 0);
    const allowedExtra = (request) => draftHours + request.courseDoc.creditHours <= MAX_TOTAL_HOURS
      && (entry.semester >= FINAL_YEAR_FROM_SEMESTER || request.courseDoc.creditHours <= MAX_EXTRA_HOURS);
    const extraCourse = extra && !extra.code ? composed.leftover.find(allowedExtra) ?? null : null;
    if (extraCourse && ['Paid', 'Deferred'].includes(extra.status)) {
      const fitted = fitCourses([...composed.courses.map((course) => ({ offering: state.offerings.byCode.get(course.courseCode), courseDoc: state.courses.get(course.courseCode) })), extraCourse], { preferred: [cohortPreference(entry)] });
      if (!fitted.skipped.length) composed.courses = fitted.courses;
    }
    state.drafts.set(entry.key, { ...composed, extraCourse });
    assert(composed.courses.length, `${entry.fullName} has no courses to schedule.`);
    let courses = composed.courses;
    const validationIssues = [];
    if (scenario.draft === 'incomplete') {
      const withLab = courses.find((course) => course.lab);
      courses = courses.map((course) => (course === withLab ? { ...course, lab: null } : course));
    }
    if (scenario.draft === 'clash') {
      const [first, ...rest] = courses;
      const offering = state.offerings.byCode.get(first.courseCode);
      const target = ['tutorial', 'lecture', 'lab'].find((key) => first[key]);
      const label = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab' }[target];
      const alternative = offering.groups.filter((group) => group.type === label && group.groupNumber !== first[target].groupNumber)
        .find((group) => clashes([...rest, { ...first, [target]: snapshotGroup(group) }]));
      assert(alternative, `no clashing alternative found for ${entry.fullName}.`);
      courses = [{ ...first, [target]: snapshotGroup(alternative) }, ...rest];
      validationIssues.push({ message: `Timetable clash: ${first.courseCode} ${target} group ${alternative.groupNumber} overlaps another assigned slot.`, blocking: true });
    }
    const reviewer = scenario.reviewer ? personByKey.get(scenario.reviewer) : null;
    const draft = {
      _id: oid(`draft:${entry.key}:${term.name}`), student: entry._id, term: term._id, groupNumber: cohortPreference(entry),
      courses, requiredCourses: composed.mandatoryCodes.map((code) => state.courses.get(code)._id)
        .filter((courseId) => courses.some((course) => id(course.course) === id(courseId))),
      mandatoryCourseSelectionCompleted: true, validationIssues, workflowHistory: [],
      readyForStudentReviewAt: null, readyForStudentReviewBy: null, finalizedAt: null,
      createdAt: daysAgo(now, 12), updatedAt: daysAgo(now, scenario.draft === 'rfr' ? 6 : 3),
    };
    const karim = personByKey.get('karim');
    const nadia = personByKey.get('nadia');
    if (scenario.draft === 'processed') {
      draft.workflowHistory = [
        { action: 'processed', actor: karim._id, at: daysAgo(now, 10) },
        { action: 'reopened', actor: nadia._id, at: daysAgo(now, 8), reason: 'Moved to the morning lecture group after a medical request.' },
        { action: 'processed', actor: karim._id, at: daysAgo(now, 6) },
      ];
      draft.finalizedAt = daysAgo(now, 6);
      draft.updatedAt = daysAgo(now, 6);
      const processed = { processedAt: daysAgo(now, 6), templateId: null, term: term._id, groupNumber: draft.groupNumber, courses, bachelorProject: null };
      state.processed.set(entry.key, processed);
      await User.collection.updateOne({ _id: entry._id }, { $set: { 'studentProfile.processedSchedule': processed } });
      for (const record of currentRecords(entry, courses)) await putDocument(AcademicRecord, record, { now });
    }
    if (scenario.draft === 'reopened') {
      draft.workflowHistory = [
        { action: 'processed', actor: karim._id, at: daysAgo(now, 9) },
        { action: 'reopened', actor: karim._id, at: daysAgo(now, 3), reason: 'The student\'s DMET 502 lab group must change after a room reallocation.' },
      ];
      draft.updatedAt = daysAgo(now, 3);
    }
    if (scenario.draft === 'rfr') {
      draft.readyForStudentReviewAt = daysAgo(now, 5);
      draft.readyForStudentReviewBy = reviewer._id;
    }
    await putDocument(ScheduleDraft, draft, { now });
    state.drafts.get(entry.key).doc = draft;
  }
  log(`Advising students: ${state.drafts.size} drafts or processed schedules.`);
}

// ---------------------------------------------------------------- requests

async function project(student, type, status, sourceModel, sourceId, at) {
  await putDocument(AdvisingRequest, { _id: oid(`projection:${sourceModel}:${sourceId}`), student, type, status, sourceModel, sourceId, createdAt: at, updatedAt: at });
}

const slotSnapshotOf = (slot) => (slot ? { groupNumber: slot.groupNumber, meetings: slot.meetings ?? [] } : null);

async function seedRequests(state) {
  const { now } = state;
  const term = state.terms.get(SCHEDULING_TERM);
  const nadia = personByKey.get('nadia');
  const counts = {};
  const bump = (name) => { counts[name] = (counts[name] ?? 0) + 1; };

  // Whole-schedule swaps (requirements 34-39).
  const template = (entry, group) => state.templates.get(`${entry.major}:${entry.semester}:${group}`);
  const swap = async (key, desired, status, extra = {}) => {
    const entry = personByKey.get(key);
    const processed = state.processed.get(key);
    const current = extra.currentTemplate ?? processed.templateId;
    const doc = {
      _id: oid(`swap:${key}:${status}`), student: entry._id, term: extra.term ?? term._id, currentGroup: extra.currentGroup ?? processed.groupNumber,
      currentTemplate: current, courseCodes: extra.courseCodes ?? [...new Set(processed.courses.map((course) => course.courseCode))].sort(),
      currentSchedule: extra.currentSchedule ?? JSON.parse(JSON.stringify(processed.courses)),
      desiredGroups: desired.map((group) => ({ template: extra.desiredTemplate?.(group) ?? template(entry, group)._id, groupNumber: group })),
      status, createdAt: extra.createdAt ?? daysAgo(now, 6), updatedAt: extra.updatedAt ?? daysAgo(now, 6), ...extra.fields,
    };
    await putDocument(SwapRequest, doc, { now });
    bump('swap requests');
  };
  await swap('amrFathy', ['1'], 'Open', { createdAt: daysAgo(now, 4) });
  await swap('youssefRamadan', ['1'], 'Open', { createdAt: daysAgo(now, 2) });
  await swap('karimMahmoud', ['2', '3'], 'Open', { createdAt: daysAgo(now, 5) });
  await swap('lailaIbrahim', ['1'], 'Open', { createdAt: daysAgo(now, 3) });
  await swap('rawanTamer', ['2'], 'Open', { createdAt: daysAgo(now, 1) });
  await swap('samer', ['3'], 'Withdrawn', { createdAt: daysAgo(now, 9), updatedAt: daysAgo(now, 7), fields: { withdrawnAt: daysAgo(now, 7) } });
  await swap('ahmedMostafa', ['2'], 'Withdrawn', { createdAt: daysAgo(now, 11), updatedAt: daysAgo(now, 10), fields: { withdrawnAt: daysAgo(now, 10) } });
  // Completed: Hana (group 1) wanted group 2; Mai (group 2) took it, so they swapped.
  const hana = personByKey.get('hanaMostafa');
  await swap('hanaMostafa', ['2'], 'Completed', {
    currentGroup: '1', currentTemplate: template(hana, '1')._id, currentSchedule: state.processed.get('maiAdel').courses,
    createdAt: daysAgo(now, 12), updatedAt: daysAgo(now, 8),
    fields: { completedBy: personByKey.get('maiAdel')._id, completedAt: daysAgo(now, 8), completedGroup: '2' },
  });
  // Expired: Farah's request from Winter 2025 (when she was in semester 5) expired when that term started.
  const winter2025 = state.terms.get('Winter 2025');
  const oldTemplates = await StandardScheduleTemplate.collection.find({ term: winter2025._id, major: 'CSEN', semester: 5, isPublished: true }).sort({ studyGroup: 1 }).toArray();
  if (oldTemplates.length >= 2) {
    const codes = [];
    for (const item of oldTemplates[0].courses) {
      const offering = await CourseOffering.collection.findOne({ _id: item.courseOffering });
      const courseDoc = offering ? await Course.collection.findOne({ _id: offering.course }) : null;
      if (courseDoc) codes.push(courseDoc.code);
    }
    await swap('farahSamir', [], 'Expired', {
      term: winter2025._id, currentGroup: oldTemplates[0].studyGroup, currentTemplate: oldTemplates[0]._id, courseCodes: [...new Set(codes)].sort(), currentSchedule: [],
      createdAt: new Date('2025-09-10T09:00:00Z'), updatedAt: new Date('2025-09-20T00:00:00Z'),
      fields: { expiredAt: new Date('2025-09-20T00:00:00Z'), desiredGroups: [{ template: oldTemplates[1]._id, groupNumber: oldTemplates[1].studyGroup }] },
    });
  }
  for (const [key, status] of [['ahmedMostafa', 'Swap Withdrawn'], ['samer', 'Swap Withdrawn'], ['amrFathy', 'Swap Request Open'], ['youssefRamadan', 'Swap Request Open'],
    ['karimMahmoud', 'Swap Request Open'], ['lailaIbrahim', 'Swap Request Open'], ['rawanTamer', 'Swap Request Open'], ['hanaMostafa', 'Swap Completed'],
    ['maiAdel', 'Swap Completed'], ['farahSamir', 'Swap Expired']]) state.expected.set(key, status);

  for (const entry of ADVISING_STUDENTS) {
    const scenario = SCENARIOS[entry.scenario];
    const draftState = state.drafts.get(entry.key);
    const advisor = entry.advisor ? personByKey.get(entry.advisor) : null;
    const studentId = (await User.collection.findOne({ _id: entry._id })).studentProfile.studentId;

    // Slot-change requests (requirements 40-48) on Ready-for-review drafts.
    for (const [index, change] of (scenario.slotChanges ?? []).entries()) {
      const draft = draftState.doc;
      const label = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab' }[change.component];
      const course = draft.courses.find((item) => item[change.component]) ?? draft.courses[0];
      const offering = state.offerings.byCode.get(course.courseCode);
      const current = course[change.component];
      const alternative = offering.groups.find((group) => group.type === label && group.groupNumber !== current.groupNumber);
      const at = daysAgo(now, 4 - index);
      const doc = {
        _id: oid(`slotchange:${entry.key}:${index}`), student: entry._id, draft: draft._id, term: term._id, course: course.course,
        courseCode: course.courseCode, courseName: course.courseName, componentType: change.component, status: change.status,
        currentSlot: slotSnapshotOf(change.status === 'approved' ? snapshotGroup(alternative) : current),
        preferenceNote: change.status === 'approved' ? `Please move me to ${change.component} group ${current.groupNumber}; I commute on that day.`
          : `I would prefer ${change.component} group ${alternative?.groupNumber ?? 'another group'} if a seat is free.`,
        withdrawnAt: change.status === 'withdrawn' ? daysAgo(now, 2) : null,
        response: ['approved', 'rejected'].includes(change.status) ? {
          note: change.status === 'approved' ? 'Approved: a seat was available and there is no clash.' : 'Rejected: the requested group is full.',
          respondedBy: advisor._id, respondedByName: advisor.fullName, respondedByRole: 'advisor', respondedAt: daysAgo(now, 3 - index),
          replacementSlot: change.status === 'approved' ? slotSnapshotOf(current) : null,
        } : { note: '', respondedBy: null, respondedByName: null, respondedByRole: null, respondedAt: null, replacementSlot: null },
        createdAt: at, updatedAt: at,
      };
      await putDocument(SlotChangeRequest, doc, { now });
      await project(entry._id, 'slot_change', change.status, 'SlotChangeRequest', doc._id, at);
      bump('slot-change requests');
    }

    // Mandatory-course removal requests (requirements 64-69).
    for (const [index, removal] of (scenario.removals ?? []).entries()) {
      const course = state.courses.get(removal.code);
      const at = daysAgo(now, 8 - index * 2);
      const decided = removal.status !== 'pending';
      const doc = {
        _id: oid(`removal:${entry.key}:${removal.code}`), student: entry._id, studentId, studentName: entry.fullName, course: course._id,
        courseCode: course.code, courseName: course.name, requestedBy: { user: advisor._id, fullName: advisor.fullName, email: advisor.email },
        reasonType: removal.reasonType, reason: removal.reason, status: removal.status,
        responseNote: decided ? removal.note : null, decidedBy: decided ? nadia._id : null, decidedByName: decided ? nadia.fullName : null,
        decidedAt: decided ? daysAgo(now, 6 - index * 2) : null, createdAt: at, updatedAt: decided ? daysAgo(now, 6 - index * 2) : at,
      };
      await putDocument(MandatoryCourseRemovalRequest, doc, { now });
      await project(entry._id, 'mandatory_course_removal', removal.status, 'MandatoryCourseRemovalRequest', doc._id, at);
      if (removal.status === 'approved') {
        await putDocument(MandatoryCourseRemoval, {
          _id: oid(`removal-decision:${entry.key}:${removal.code}`), student: entry._id, course: course._id, courseCode: course.code, status: 'approved',
          approvedBy: { user: nadia._id, fullName: nadia.fullName, role: 'coordinator' }, approvedAt: doc.decidedAt, reason: removal.note,
          sourceModel: 'MandatoryCourseRemovalRequest', sourceId: doc._id, createdAt: doc.decidedAt, updatedAt: doc.decidedAt,
        }, { now });
      }
      bump('mandatory-removal requests');
    }

    // Exit-exam requests (requirements 108, 109, 115).
    if (scenario.exitExam) {
      const exam = scenario.exitExam;
      const course = state.courses.get(exam.code);
      const decided = exam.status !== 'pending';
      const doc = {
        _id: oid(`exitexam:${entry.key}`), student: entry._id, studentId, studentName: entry.fullName, course: course._id, courseCode: course.code,
        courseName: course.name, requestedBy: { user: advisor._id, fullName: advisor.fullName, email: advisor.email },
        reasonType: exam.reasonType, explanation: exam.explanation, status: exam.status,
        responseNote: decided ? (exam.note ?? 'Approved: the exit exam may replace the course in the graduation plan.') : null,
        decidedBy: decided ? nadia._id : null, decidedByName: decided ? nadia.fullName : null, decidedAt: decided ? daysAgo(now, 9) : null,
        createdAt: daysAgo(now, 11), updatedAt: decided ? daysAgo(now, 9) : daysAgo(now, 11),
      };
      await putDocument(ExitExamRequest, doc, { now });
      await project(entry._id, 'exit_exam', exam.status, 'ExitExamRequest', doc._id, doc.createdAt);
      bump('exit-exam requests');
    }

    // Graduation plans (requirements 103-114), checked with the app's own plan validator.
    if (scenario.plan) {
      const planSpec = scenario.plan;
      const planAdvisor = personByKey.get(planSpec.advisor);
      const history = await buildAcademicHistory(entry._id);
      const exitExamCode = scenario.exitExam?.status === 'approved' ? scenario.exitExam.code : null;
      const limit = calculateCreditHourAllowance(history.student.currentSemester, history.summary.gpa).allowedHours ?? 34;
      const assignments = assignPlan(history.remaining, limit, exitExamCode, planSpec.partial);
      const evaluation = evaluatePlanAssignments({ remaining: history.remaining, assignments, limit, exitExamCourseCode: exitExamCode });
      if (['submitted', 'accepted'].includes(planSpec.status)) {
        assert(evaluation.canSubmit, `${entry.fullName}'s plan is not submittable: ${JSON.stringify(evaluation.issues ?? evaluation.fieldErrors)} unassigned ${JSON.stringify(evaluation.unassigned)}`);
      }
      const byCode = new Map(history.remaining.map((course) => [course.code, course]));
      const status = planSpec.status === 'rejected' ? 'draft' : planSpec.status;
      const submittedAt = ['submitted', 'accepted'].includes(planSpec.status) ? daysAgo(now, 7) : null;
      const doc = {
        _id: oid(`plan:${entry.key}`), student: entry._id, studentId, studentName: entry.fullName,
        advisor: { user: planAdvisor._id, fullName: planAdvisor.fullName, email: planAdvisor.email }, status,
        assignments: assignments.map((assignment) => {
          const course = byCode.get(assignment.courseCode);
          return { course: state.courses.get(assignment.courseCode)._id, courseCode: assignment.courseCode, courseName: course.name, creditHours: course.creditHours, termSlot: assignment.termSlot };
        }),
        submittedAt, acceptedAt: planSpec.status === 'accepted' ? daysAgo(now, 5) : null,
        lastDecision: planSpec.status === 'accepted' ? { decision: 'accepted', responseNote: 'Accepted: every remaining requirement fits in the next academic year.', decidedBy: nadia._id, decidedByName: nadia.fullName, decidedAt: daysAgo(now, 5) }
          : planSpec.status === 'rejected' ? { decision: 'rejected', responseNote: planSpec.note, decidedBy: nadia._id, decidedByName: nadia.fullName, decidedAt: daysAgo(now, 4) } : null,
        createdAt: daysAgo(now, 14), updatedAt: daysAgo(now, planSpec.status === 'draft' ? 2 : 4),
      };
      await putDocument(GraduationPlan, doc, { now });
      if (['submitted', 'accepted'].includes(planSpec.status)) {
        await project(entry._id, 'graduation_plan', planSpec.status === 'accepted' ? 'approved' : 'pending', 'GraduationPlan', doc._id, submittedAt);
      }
      bump('graduation plans');
    }

    // Extra-hours requests (requirements 83-102).
    if (scenario.extraHours) await seedExtraHours(state, entry, scenario, draftState, advisor, bump);

    // Scheduling preferences (requirements 57, 58).
    if (scenario.preferences) {
      const preferred = state.offerings.byCode.get(state.drafts.get(entry.key)?.courses[0]?.courseCode
        ?? CURRICULUM.find((item) => item.majors.includes(entry.major) && planSemester(item, entry.major) === entry.semester && state.offerings.byCode.has(item.code)).code);
      const tutorial = preferred.groups.find((group) => group.type === 'Tutorial') ?? preferred.groups[0];
      const course = state.courses.get(preferred.courseCode ?? [...state.courses.values()].find((item) => id(item._id) === id(preferred.course)).code);
      await putDocument(SchedulingPreference, {
        _id: oid(`preferences:${entry.key}`), student: entry._id, term: term._id, version: 2, submittedAt: daysAgo(now, 13),
        note: 'I work part-time on Thursday afternoons; mornings suit me best.',
        items: [
          { type: 'day_off', rank: 1, day: 'Thursday' },
          { type: 'prefer_time_range', rank: 2, startTime: '08:15', endTime: '13:15' },
          { type: 'avoid_day', rank: 3, day: 'Saturday' },
          { type: 'preferred_group', rank: 4, courseOffering: preferred._id, groupType: tutorial.type, groupNumber: tutorial.groupNumber, courseCode: course.code, courseName: course.name },
        ].map((item) => ({ day: null, startTime: null, endTime: null, courseOffering: null, groupType: null, groupNumber: null, courseCode: null, courseName: null, ...item })),
        createdAt: daysAgo(now, 16), updatedAt: daysAgo(now, 13),
      }, { now });
      bump('scheduling preferences');
    }
  }

  // Schedule activity history (requirements 123-126), mirroring the drafts' workflow history.
  for (const key of ['aliShebl', 'mohamedAnwar']) {
    const entry = personByKey.get(key);
    const draft = state.drafts.get(key).doc;
    const studentId = (await User.collection.findOne({ _id: entry._id })).studentProfile.studentId;
    let version = 0;
    for (const [index, event] of draft.workflowHistory.entries()) {
      if (event.action === 'processed') version += 1;
      const staff = ALL_PEOPLE.find((person) => id(person._id) === id(event.actor));
      await mongoose.connection.db.collection(ACTIVITY_HISTORY_SOURCE.collection).replaceOne({ _id: oid(`activity:${key}:${index}`) }, {
        _id: oid(`activity:${key}:${index}`), student: entry._id, studentId, action: event.action === 'processed' ? 'Processed' : 'Reopened',
        scheduleVersion: version, staff: staff._id, staffName: staff.fullName, staffEmail: staff.email, staffRole: staff.role,
        reason: event.reason ?? null, createdAt: event.at, updatedAt: event.at,
      }, { upsert: true });
      bump('activity history entries');
    }
  }
  log(`Requests: ${Object.entries(counts).map(([name, count]) => `${count} ${name}`).join(', ')}.`);
}

// Assigns every remaining course to the first Winter/Spring/Summer slot of the next year that
// offers it, respects prerequisite order and stays within the per-term limit.
function assignPlan(remaining, limit, exitExamCode, partial) {
  const slots = ['winter', 'spring', 'summer'];
  const season = { winter: 'Winter', spring: 'Spring', summer: 'Summer' };
  const load = { winter: 0, spring: 0, summer: 0 };
  const placed = new Map();
  const pending = remaining.filter((course) => course.code !== exitExamCode);
  for (let pass = 0; pass < 3; pass += 1) {
    for (const course of pending) {
      if (placed.has(course.code)) continue;
      const slot = slots.find((candidate) => course.offeringSeasons.includes(season[candidate])
        && load[candidate] + course.creditHours <= limit
        && course.prerequisites.every((prerequisite) => prerequisite.passed
          || (placed.has(prerequisite.code) && slots.indexOf(placed.get(prerequisite.code)) < slots.indexOf(candidate))));
      if (slot) { placed.set(course.code, slot); load[slot] += course.creditHours; }
    }
  }
  const assignments = [...placed.entries()].map(([courseCode, termSlot]) => ({ courseCode, termSlot }));
  return partial ? assignments.filter((assignment) => assignment.termSlot === 'winter') : assignments;
}

async function seedExtraHours(state, entry, scenario, draftState, advisor, bump) {
  const { now } = state;
  const term = state.terms.get(SCHEDULING_TERM);
  const nadia = personByKey.get('nadia');
  const spec = scenario.extraHours;
  const course = spec.code ? state.courses.get(spec.code) : draftState?.extraCourse?.courseDoc;
  assert(course, `${entry.fullName} has no course for an extra-hours request.`);
  const records = state.histories.get(entry.key).records;
  const isRepeat = records.some((record) => record.courseCode === course.code);
  const costMinor = course.creditHours * (isRepeat ? REPEAT_RATE_MINOR : NEW_RATE_MINOR);
  const decided = !['Pending', 'Withdrawn'].includes(spec.status);
  const doc = {
    _id: oid(`extrahours:${entry.key}`), student: entry._id, advisor: advisor._id, term: term._id,
    courses: [{ course: course._id, courseCode: course.code, courseName: course.name, creditHours: course.creditHours, isRepeat, costMinor }],
    totalCreditHours: course.creditHours, totalCostMinor: costMinor, status: spec.status,
    coordinatorNote: decided ? (spec.note ?? 'Approved: eligibility checks passed and the itemized cost is confirmed.') : undefined,
    coordinatorDecisionAt: decided ? daysAgo(now, 7) : undefined,
    settlementOption: spec.settlementOption ?? null,
    paymentReference: spec.status === 'Paid' ? `GW-${id(entry._id).slice(-8).toUpperCase()}` : spec.status === 'Deferred' ? `DEF-${id(entry._id).slice(-8).toUpperCase()}` : undefined,
    createdAt: daysAgo(now, 10), updatedAt: daysAgo(now, spec.status === 'Pending' ? 10 : 5),
  };
  await putDocument(ExtraHoursRequest, doc, { now });
  const projection = { Pending: 'pending', Rejected: 'rejected', Withdrawn: 'withdrawn' }[spec.status] ?? 'approved';
  await project(entry._id, 'extra_credit_hours', projection, 'ExtraHoursRequest', doc._id, doc.createdAt);
  // Financial records (requirements 98-101) read these collections (docs/p7/P6_CONTRACT.md).
  const db = mongoose.connection.db;
  if (spec.status === 'Paid') {
    await db.collection(P6_COLLECTIONS.payments).replaceOne({ _id: oid(`payment:${entry.key}`) }, {
      _id: oid(`payment:${entry.key}`), student: entry._id, request: doc._id, amountMinor: costMinor, transactionReference: doc.paymentReference,
      paidAt: daysAgo(now, 5), status: 'paid', createdAt: daysAgo(now, 5), updatedAt: daysAgo(now, 5),
    }, { upsert: true });
  }
  if (spec.status === 'Deferred') {
    await db.collection(P6_COLLECTIONS.deferredCharges).replaceOne({ _id: oid(`deferred:${entry.key}`) }, {
      _id: oid(`deferred:${entry.key}`), student: entry._id, request: doc._id, amountMinor: costMinor, chargeReference: doc.paymentReference,
      deferredAt: daysAgo(now, 5), status: 'pending', installment: 'Spring 2027 first installment', createdAt: daysAgo(now, 5), updatedAt: daysAgo(now, 5),
    }, { upsert: true });
  }
  bump('extra-hours requests');
}

// ---------------------------------------------------------------- notifications & wallets

async function seedNotifications(state) {
  const { now } = state;
  const notes = [
    ['ahmedMostafa', 'Schedule processed', 'Your Winter 2026 schedule (CSEN 5, group 1) has been processed.', true],
    ['ahmedMostafa', 'Open swap request for your group', 'Two students want to move into your group. Select “Open requests for my group” in Swap requests to review them.', false],
    ['mohamedSaleh', 'Schedule ready for review', 'Your Winter 2026 schedule is ready for your review.', true],
    ['mohamedSaleh', 'Slot-change request approved', 'Your tutorial change request was approved.', false],
    ['mohamedSaleh', 'Graduation plan accepted', 'Your graduation plan was accepted by the coordinator.', false],
    ['mohamedSaleh', 'Exit-exam request approved', 'The exit exam for CSEN 702 was approved.', false],
    ['salmaEmad', 'Extra hours deferred', 'The extra-hours charge was added to your next installment.', true],
    ['karim', 'Student assigned', 'Ahmed Zaki was assigned to you as an advising student.', true],
    ['karim', 'Slot-change request submitted', 'Mariam Tarek submitted a slot-change request for a lab group.', false],
    ['nadia', 'Graduation plan submitted', 'Rana Magdy\'s graduation plan was submitted for your decision.', false],
    ['nadia', 'Exit-exam request awaiting decision', 'An exit-exam request for Tarek Sobhy (CSEN 704) needs your decision.', false],
    ['nadia', 'Mandatory-course removal request', 'Mostafa Kamal has a pending removal request for MATH 301.', false],
    ['mona', 'Spring 2027 term created', 'Spring 2027 has no offerings yet. Duplicate them from a previous term.', true],
  ];
  for (const [index, [key, title, message, read]] of notes.entries()) {
    const at = daysAgo(now, notes.length - index);
    await putDocument(Notification, { _id: oid(`notification:${index}`), userId: personByKey.get(key)._id, title, message, isRead: read,
      readAt: read ? at : null, eventKey: `seed:${key}:${index}`, createdAt: at, updatedAt: at }, { now });
  }
  log(`Notifications: ${notes.length} seeded (more are produced by using the app).`);
}

async function seedWallets(state) {
  for (const entry of ADVISING_STUDENTS) {
    for (const [index, credit] of (SCENARIOS[entry.scenario].wallet ?? []).entries()) {
      await postWalletTransaction({
        studentId: entry._id, direction: 'credit', kind: 'refund', amountMinor: credit.amount * 100,
        related: { type: 'payment', sourceModel: credit.sourceModel, sourceId: oid(`wallet:${entry.key}:${index}`), label: credit.label, reference: credit.reference },
        occurredAt: daysAgo(state.now, 20),
      });
    }
  }
  log('Wallets: refund credits posted (existing wallet history is append-only and kept).');
}

// ---------------------------------------------------------------- capacities, review, statuses

async function recomputeCapacities(state) {
  const counts = new Map();
  const add = (course) => {
    for (const [key, label] of [['lecture', 'Lecture'], ['tutorial', 'Tutorial'], ['lab', 'Lab']]) {
      if (!course[key]) continue;
      const counter = `${course.courseCode}|${label}|${course[key].groupNumber}`;
      counts.set(counter, (counts.get(counter) ?? 0) + 1);
    }
  };
  for (const processed of state.processed.values()) processed.courses.forEach(add);
  for (const [key, draft] of state.drafts.entries()) if (SCENARIOS[personByKey.get(key).scenario].draft !== 'processed') draft.doc.courses.forEach(add);
  let full = null;
  for (const offering of state.offerings.list) {
    offering.groups = offering.groups.map((group) => ({ ...group, assignedCount: counts.get(`${offering.courseCode}|${group.type}|${group.groupNumber}`) ?? 0 }));
    // One deliberately full tutorial for capacity testing (requirements 47, 75-77).
    if (offering.courseCode === 'CSEN 501' && !full) {
      const group = offering.groups.find((item) => item.type === 'Tutorial' && item.assignedCount > 0);
      group.maxCapacity = group.assignedCount;
      full = `${offering.courseCode} tutorial ${group.groupNumber}`;
    }
    for (const group of offering.groups) assert(group.assignedCount <= group.maxCapacity, `${offering.courseCode} ${group.type} ${group.groupNumber} is over capacity.`);
    await CourseOffering.collection.updateOne({ _id: offering._id }, { $set: { groups: offering.groups } });
  }
  log(`Capacities recomputed from schedules and drafts; ${full} is full.`);
}

async function certifyDrafts(state) {
  for (const [key, draftState] of state.drafts.entries()) {
    const scenario = SCENARIOS[personByKey.get(key).scenario];
    if (scenario.draft === 'processed') continue;
    const draft = await ScheduleDraft.findById(draftState.doc._id).lean();
    const assessment = await assessDraft(draft);
    const complete = ['rfr', 'complete', 'reopened'].includes(scenario.draft);
    if (complete) assert(assessment.complete, `${personByKey.get(key).fullName}'s draft is not complete: ${assessment.issues.join(' ')}`);
    else assert(!assessment.complete || scenario.draft === 'mandatoryOnly', `${personByKey.get(key).fullName}'s draft should have a blocking issue.`);
    const validated = complete || scenario.draft === 'mandatoryOnly';
    await ScheduleDraft.collection.updateOne({ _id: draft._id }, { $set: {
      validatedAt: validated ? draft.updatedAt : null,
      validatedFingerprint: validated ? assessment.fingerprint : null,
      reviewFingerprint: scenario.draft === 'rfr' ? assessment.fingerprint : null,
    } });
  }
  log('Drafts validated; review fingerprints set on Ready-for-review drafts.');
}

async function writeStatuses(state) {
  for (const person of [...NORMAL_STUDENTS, ...ADVISING_STUDENTS]) {
    const status = state.expected.get(person.key) ?? null;
    await User.collection.updateOne({ _id: person._id }, status
      ? { $set: { 'studentProfile.scheduleStatus': status, 'studentProfile.blockingStep': deriveBlockingStep(status) } }
      : { $unset: { 'studentProfile.scheduleStatus': '', 'studentProfile.blockingStep': '' } });
  }
  log('Workflow statuses stored.');
}

main()
  .catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
