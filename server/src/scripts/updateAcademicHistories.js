// Targeted update for requirement 59 (advising reasons, GPA after makeups, transfer students)
// without re-running the whole seed: only the managed advising students' academic records
// (not their current enrolments), academic standings, advising reasons, standing and student
// IDs change, plus the student-ID copies kept on their requests and activity history.
//
// It snapshots everything the academic record feeds (workflow status, credit-hour allowance,
// bachelor eligibility, mandatory courses, draft validation issues) before and after, and
// prints every difference so knock-on effects are visible. Dry run by default.
//
//   npm run update:academic-histories            # dry run: prints what would change
//   npm run update:academic-histories -- --apply # back up, write, compare, regenerate docs/TEST_ACCOUNTS.md
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import '../config/loadEnvironment.js';
import { connectDatabase } from '../config/database.js';
import User from '../models/User.js';
import Course from '../models/Course.js';
import AcademicRecord from '../models/AcademicRecord.js';
import AcademicStanding from '../models/AcademicStanding.js';
import ScheduleDraft from '../models/ScheduleDraft.js';
import WalletTransaction from '../models/WalletTransaction.js';
import { getWorkflowStateMap } from '../services/workflowStatus.js';
import { buildAdvisingStudentOverview } from '../services/advisingStudentOverview.js';
import { buildMandatoryCandidates } from '../services/mandatoryCandidatesService.js';
import { assessDraft } from '../services/draftReviewService.js';
import { combineReasons, deriveAcademicStatus, loadStatusRecords } from '../services/advisingReasonsService.js';
import { ACTIVITY_HISTORY_SOURCE } from '../services/activityHistorySources.js';
import { ADVISING_STUDENTS, ALL_PEOPLE, studentIdFor } from './testData/people.js';
import { generateHistory, HISTORY } from './testData/history.js';
import { SCENARIOS } from './testData/scenarios.js';
import { CURRICULUM } from './testData/curriculum.js';
import { writeAccountsDoc } from './testData/accountsDoc.js';

// Passwords are not changed here; the login sheet repeats the seed's shared test password.
const TEST_PASSWORD = process.env.SEED_PASSWORD ?? 'DevTestPass123!';
const APPLY = process.argv.includes('--apply');
const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SNAPSHOT_COLLECTIONS = ['exit_exam_requests', 'graduation_plans', 'mandatory_course_removal_requests', ACTIVITY_HISTORY_SOURCE.collection];
const BACKUP_COLLECTIONS = ['users', 'academic_records', 'academic_standings', ...SNAPSHOT_COLLECTIONS];
const log = (...parts) => console.log(...parts);

// The seed numbers students in ALL_PEOPLE order; the same order gives the same ID suffix.
function plannedStudentIds() {
  const ids = new Map();
  let index = 0;
  for (const person of ALL_PEOPLE) {
    if (!person.semester) continue;
    index += 1;
    ids.set(person.key, studentIdFor(person, index, HISTORY[person.scenario]?.transferCredits ?? 0));
  }
  return ids;
}

// What the academic record feeds, per advising student, read through the application's services.
async function snapshot(students) {
  const statuses = await getWorkflowStateMap(await User.find({ _id: { $in: students.map((entry) => entry._id) } }).lean());
  const result = new Map();
  for (const entry of students) {
    const overview = await buildAdvisingStudentOverview(entry._id);
    const candidates = await buildMandatoryCandidates(entry._id);
    const draft = await ScheduleDraft.findOne({ student: entry._id, finalizedAt: null }).sort({ updatedAt: -1 }).lean();
    const assessment = draft ? await assessDraft(draft) : null;
    result.set(entry.key, {
      status: statuses.get(String(entry._id))?.status ?? null,
      allowance: overview?.creditHourAllowance?.allowedHours ?? null,
      bachelor: overview?.bachelorProjectEligibility?.eligible ?? null,
      mandatory: (candidates?.mandatory ?? []).map((course) => course.courseCode).sort().join(', ') || 'none',
      draftIssues: assessment ? assessment.issues.map((issue) => issue.message).sort().join(' | ') || 'none' : 'no open draft',
    });
  }
  return result;
}

function printDifferences(before, after, students) {
  let differences = 0;
  for (const entry of students) {
    const left = before.get(entry.key);
    const right = after.get(entry.key);
    for (const field of Object.keys(left)) {
      if (String(left[field]) === String(right[field])) continue;
      differences += 1;
      log(`  ${entry.fullName}: ${field} ${left[field]} -> ${right[field]}`);
    }
  }
  if (!differences) log('  No knock-on changes.');
  return differences;
}

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to update test data in production.');
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not set.');
  // Read-only until --apply: no index builds on connect.
  mongoose.set('autoIndex', false);
  await connectDatabase(process.env.MONGODB_URI);
  const db = mongoose.connection.db;
  const now = new Date();
  log(`Database: ${db.databaseName}. Mode: ${APPLY ? 'APPLY' : 'dry run (pass --apply to write)'}.`);

  const courses = await Course.find({ code: { $in: CURRICULUM.map((course) => course.code) } }).select('code').lean();
  const courseIds = new Map(courses.map((course) => [course.code, course._id]));
  const missingCourses = CURRICULUM.filter((course) => !courseIds.has(course.code)).map((course) => course.code);
  if (missingCourses.length) throw new Error(`Catalogue is missing ${missingCourses.join(', ')}; run the full seed instead.`);
  const present = new Set((await User.find({ _id: { $in: ADVISING_STUDENTS.map((entry) => entry._id) } }).select('_id').lean()).map((user) => String(user._id)));
  const students = ADVISING_STUDENTS.filter((entry) => present.has(String(entry._id)));
  const skipped = ADVISING_STUDENTS.filter((entry) => !present.has(String(entry._id)));
  if (skipped.length) log(`Skipping students not in this database: ${skipped.map((entry) => entry.fullName).join(', ')}`);
  const studentIds = plannedStudentIds();

  const plans = [];
  for (const entry of students) {
    const history = generateHistory(entry, courseIds, { now });
    const user = await User.findById(entry._id).select('studentProfile').lean();
    const profile = user.studentProfile ?? {};
    const reasons = combineReasons(SCENARIOS[entry.scenario].reasons, deriveAcademicStatus(history.records).reasons);
    const standing = history.standings.at(-1)?.standing ?? 'Good standing';
    const oldRecords = await AcademicRecord.countDocuments({ student: entry._id, status: { $ne: 'current' } });
    plans.push({ entry, history, reasons, standing, studentId: studentIds.get(entry.key), before: {
      reasons: (profile.advisingReasons ?? []).join(', ') || 'none', standing: profile.academicStanding ?? 'none',
      studentId: profile.studentId ?? 'none', records: oldRecords,
    } });
  }

  log('\nPlanned changes:');
  for (const plan of plans) {
    const changes = [];
    if (plan.before.reasons !== plan.reasons.join(', ')) changes.push(`reasons ${plan.before.reasons} -> ${plan.reasons.join(', ')}`);
    if (plan.before.standing !== plan.standing) changes.push(`standing ${plan.before.standing} -> ${plan.standing}`);
    if (plan.before.studentId !== plan.studentId) changes.push(`student ID ${plan.before.studentId} -> ${plan.studentId}`);
    const credits = plan.history.records.filter((record) => record.transferCredit).length;
    changes.push(`records ${plan.before.records} -> ${plan.history.records.length}${credits ? ` (${credits} transfer credits)` : ''}`);
    log(`  ${plan.entry.fullName}: ${changes.join('; ')}`);
  }

  log('\nCapturing what the records feed (before)...');
  const before = await snapshot(students);
  if (!APPLY) {
    log('\nNothing was written. Re-run with --apply.');
    return;
  }

  const backupDir = path.join(SERVER_ROOT, 'seed-backups', `academic-histories-${now.toISOString().replace(/[:.]/g, '-')}`);
  const { mkdir, writeFile } = await import('node:fs/promises');
  await mkdir(backupDir, { recursive: true });
  for (const name of BACKUP_COLLECTIONS) {
    await writeFile(path.join(backupDir, `${name}.json`), JSON.stringify(await db.collection(name).find().toArray(), null, 1));
  }
  log(`\nBacked up ${BACKUP_COLLECTIONS.join(', ')} to ${backupDir}`);

  for (const plan of plans) {
    const { entry, history } = plan;
    await mongoose.connection.transaction(async (session) => {
      // Current enrolments belong to the Winter 2026 schedule and are left alone.
      await AcademicRecord.collection.deleteMany({ student: entry._id, status: { $ne: 'current' } }, { session });
      await AcademicStanding.collection.deleteMany({ student: entry._id }, { session });
      for (const record of history.records) {
        const doc = new AcademicRecord(record);
        await doc.validate();
        await AcademicRecord.collection.insertOne({ ...doc.toObject({ depopulate: true }), createdAt: record.createdAt, updatedAt: now }, { session });
      }
      for (const { termName: _name, ...standing } of history.standings) {
        const doc = new AcademicStanding(standing);
        await doc.validate();
        await AcademicStanding.collection.insertOne({ ...doc.toObject({ depopulate: true }), createdAt: standing.createdAt, updatedAt: now }, { session });
      }
      await User.collection.updateOne({ _id: entry._id }, { $set: {
        'studentProfile.advisingReasons': plan.reasons, 'studentProfile.academicStanding': plan.standing,
        'studentProfile.studentId': plan.studentId, updatedAt: now,
      } }, { session });
      for (const name of SNAPSHOT_COLLECTIONS) {
        await db.collection(name).updateMany({ student: entry._id }, { $set: { studentId: plan.studentId } }, { session });
      }
    });
  }
  log(`Rewrote the academic history of ${plans.length} advising students.`);

  log('\nKnock-on changes (after vs before):');
  const after = await snapshot(students);
  printDifferences(before, after, students);

  log('\nChecks:');
  let failures = 0;
  for (const plan of plans) {
    const status = deriveAcademicStatus(await loadStatusRecords(plan.entry._id));
    const stored = (await User.findById(plan.entry._id).select('studentProfile.advisingReasons').lean()).studentProfile.advisingReasons;
    const ok = stored.length > 0 && combineReasons(stored, status.reasons).join() === stored.join();
    if (!ok) failures += 1;
    log(`  ${ok ? 'PASS' : 'FAIL'}  ${plan.entry.fullName}: ${stored.join(', ')}`);
  }

  // The login sheet reflects the database as it now is.
  const statuses = await getWorkflowStateMap(await User.find({ _id: { $in: ALL_PEOPLE.map((person) => person._id) } }).lean());
  const expected = new Map(ALL_PEOPLE.map((person) => [person.key, statuses.get(String(person._id))?.status ?? null]));
  const balances = new Map();
  for (const entry of ADVISING_STUDENTS) {
    const latest = await WalletTransaction.findOne({ student: entry._id }).sort({ seq: -1 }).lean();
    if (latest) balances.set(entry.key, latest.balanceAfterMinor / 100);
  }
  await writeAccountsDoc({ state: { now, expected }, report: { balances, warnings: [] }, password: TEST_PASSWORD, root: path.resolve(SERVER_ROOT, '..') });
  log('\nLogin sheet written to docs/TEST_ACCOUNTS.md.');
  if (failures) throw new Error(`${failures} check(s) failed.`);
}

main()
  .catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
