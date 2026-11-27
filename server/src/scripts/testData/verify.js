import mongoose from 'mongoose';
import User from '../../models/User.js';
import ScheduleDraft from '../../models/ScheduleDraft.js';
import StandardScheduleTemplate from '../../models/StandardScheduleTemplate.js';
import WalletTransaction from '../../models/WalletTransaction.js';
import { getWorkflowStateMap } from '../../services/workflowStatus.js';
import { assessDraft } from '../../services/draftReviewService.js';
import { selectVisibleSchedule } from '../../services/scheduleVisibility.js';
import { listEligibleOpenRequests } from '../../services/swapService.js';
import { getEligibleOtherCourses } from '../../services/eligibleOtherCoursesService.js';
import { buildAdvisingStudentOverview } from '../../services/advisingStudentOverview.js';
import { buildMandatoryCandidates } from '../../services/mandatoryCandidatesService.js';
import { buildTranscript, listAttendedYears } from '../../services/academicHistoryService.js';
import { combineReasons, deriveAcademicStatus, loadStatusRecords } from '../../services/advisingReasonsService.js';
import AcademicStanding from '../../models/AcademicStanding.js';
import { ADVISING_REASONS } from '../../models/advisingReasons.js';
import { HISTORY } from './history.js';
import { ADVISING_STUDENTS, NORMAL_STUDENTS, personByKey } from './people.js';
import { SCENARIOS } from './scenarios.js';
import { SCHEDULING_TERM } from './terms.js';
import { id } from './util.js';

// Known application issue: services/workflowStatus.js compares the stored swap status with
// 'open' while SwapRequest stores 'Open', so students with an open request show "Schedule Assigned".
const KNOWN_SWAP_STATUS_BUG = 'Swap Request Open';

// Reads the seeded data back through the application's own services. Fails if any check fails;
// returns the details used by the login sheet.
export async function verifySeed(state) {
  const db = mongoose.connection.db;
  const checks = [];
  const warnings = [];
  const check = (name, ok, detail = '') => checks.push({ name, ok: Boolean(ok), detail });
  const key = (name) => personByKey.get(name)._id;

  // 1. No reference points at a missing document.
  const termIds = new Set((await db.collection('terms').find().project({ _id: 1 }).toArray()).map((term) => id(term._id)));
  for (const name of ['courseofferings', 'standard_schedule_templates', 'schedule_drafts', 'scheduling_preferences', 'academic_standings',
    'schedule_swap_requests', 'slot_change_requests', 'extra_hours_requests']) {
    const dangling = await db.collection(name).countDocuments({ term: { $nin: [...termIds].map((value) => new mongoose.Types.ObjectId(value)) } });
    check(`${name}: every term exists`, dangling === 0, `${dangling} dangling`);
  }
  const courseIds = (await db.collection('courses').find().project({ _id: 1 }).toArray()).map((course) => course._id);
  for (const name of ['courseofferings', 'academic_records']) {
    const dangling = await db.collection(name).countDocuments({ course: { $nin: courseIds } });
    check(`${name}: every course exists`, dangling === 0, `${dangling} dangling`);
  }
  const offeringIds = (await db.collection('courseofferings').find().project({ _id: 1 }).toArray()).map((offering) => offering._id);
  const badTemplates = await db.collection('standard_schedule_templates').countDocuments({ 'courses.courseOffering': { $nin: offeringIds, $exists: true } });
  check('templates: every offering exists', badTemplates === 0, `${badTemplates} templates with missing offerings`);
  const badProcessed = await db.collection('users').countDocuments({ 'studentProfile.processedSchedule.term': { $ne: null, $exists: true,
    $nin: [...termIds].map((value) => new mongoose.Types.ObjectId(value)) } });
  check('users: processed-schedule terms exist', badProcessed === 0, `${badProcessed} dangling`);
  check('no MET major or faculty remains', !(await db.collection('users').countDocuments({ 'studentProfile.major': 'MET' }))
    && !(await db.collection('courses').countDocuments({ faculty: 'MET' })) && !(await db.collection('courseofferings').countDocuments({ eligibleMajors: 'MET' })));

  // 2. Capacities match the schedules.
  const term = state.terms.get(SCHEDULING_TERM);
  const offerings = await db.collection('courseofferings').find({ term: term._id }).toArray();
  const over = offerings.flatMap((offering) => offering.groups.filter((group) => group.assignedCount > group.maxCapacity));
  check('Winter 2026: no group over capacity', !over.length);

  // 3. CSEN and DMET cohorts never share an offering group.
  const templates = await StandardScheduleTemplate.find({ term: term._id }).lean();
  const mixed = templates.filter((template) => template.courses.some((course) => [course.lectureGroup, course.tutorialGroup, course.labGroup]
    .filter(Boolean).some((group) => (template.major === 'CSEN' ? Number(group) > 3 : Number(group) < 4))));
  check('templates: CSEN uses groups 1-3, DMET groups 4-5', !mixed.length);

  // 4. Workflow statuses, derived exactly as the directory and dashboard derive them.
  const students = await User.find({ _id: { $in: [...NORMAL_STUDENTS, ...ADVISING_STUDENTS].map((entry) => entry._id) } }).lean();
  const derived = await getWorkflowStateMap(students);
  for (const entry of [...NORMAL_STUDENTS, ...ADVISING_STUDENTS]) {
    const expected = state.expected.get(entry.key) ?? null;
    const actual = derived.get(id(entry._id))?.status ?? null;
    if (expected === KNOWN_SWAP_STATUS_BUG && actual === 'Schedule Assigned') {
      warnings.push(`${entry.fullName}: has an open swap request but the directory shows "Schedule Assigned" (open/Open comparison in services/workflowStatus.js).`);
      continue;
    }
    check(`${entry.fullName}: workflow status ${expected}`, actual === expected, `derived ${actual}`);
  }

  // 5. Student visibility of drafts and processed schedules.
  for (const entry of ADVISING_STUDENTS) {
    const scenario = SCENARIOS[entry.scenario];
    if (!scenario.draft) continue;
    const student = students.find((item) => id(item._id) === id(entry._id));
    const draft = await ScheduleDraft.findOne({ student: entry._id, finalizedAt: null }).sort({ updatedAt: -1 }).lean();
    const offeringsForDraft = draft ? (await assessDraft(draft)).offerings : [];
    const visible = selectVisibleSchedule(student, draft, false, offeringsForDraft)?.status ?? 'hidden';
    const want = scenario.draft === 'rfr' ? 'ready_for_student_review' : scenario.draft === 'processed' ? 'processed' : 'hidden';
    check(`${entry.fullName}: student sees ${want}`, visible === want, `sees ${visible}`);
  }

  // 6. Swaps: the model normal student can complete two open requests.
  const openForAhmed = await listEligibleOpenRequests(key('ahmedMostafa'));
  check('Ahmed Mostafa sees 2 eligible open swap requests', openForAhmed.length === 2, `${openForAhmed.length}`);
  const openForZiad = await listEligibleOpenRequests(key('ziadAshraf'));
  check('Ziad Ashraf sees Karim Mahmoud\'s swap request', openForZiad.length === 1, `${openForZiad.length}`);

  // 7. Eligible other courses exclude courses with unmet prerequisites.
  const eligible = await getEligibleOtherCourses(key('kareemLotfy'), term._id);
  const codes = (eligible?.courses ?? []).map((course) => course.code);
  check('Kareem Lotfy: eligible courses listed, CSEN 301 excluded', codes.length && !codes.includes('CSEN 301'), codes.join(', '));

  // 8. Bachelor eligibility and allowances.
  const bachelor = async (name) => (await buildAdvisingStudentOverview(key(name)))?.bachelorProjectEligibility?.eligible;
  check('Ahmed Zaki is bachelor-eligible with two failed courses', await bachelor('ahmedZaki') === true);
  check('Lina Hesham is not bachelor-eligible', await bachelor('linaHesham') === false);
  check('Mohamed Saleh is bachelor-eligible', await bachelor('mohamedSaleh') === true);
  const youssef = await buildAdvisingStudentOverview(key('youssefSamer'));
  check('Youssef Samer: probation allowance 23 hours', youssef.creditHourAllowance.allowedHours === 23 && youssef.creditHourAllowance.isProbation,
    JSON.stringify(youssef.creditHourAllowance));

  // 9. Mandatory candidates respect approved removals.
  const candidates = (await buildMandatoryCandidates(key('mostafaKamal'))).mandatory.map((course) => course.courseCode).sort();
  check('Mostafa Kamal: MATH 301 and ELCT 301 mandatory, PHYSP 301 removed', candidates.join() === 'ELCT 301,MATH 301', candidates.join(', '));

  // 10. Transcripts span several academic years with makeups.
  const years = await listAttendedYears(key('nadaSamy'));
  const yearList = (years?.years ?? years ?? []).map((year) => year.academicYear ?? year);
  let makeups = 0;
  for (const year of yearList) {
    const transcript = await buildTranscript(key('nadaSamy'), year);
    makeups += JSON.stringify(transcript ?? {}).includes('firstMakeup') ? 1 : 0;
  }
  check('Nada Samy: makeups appear in two academic years', makeups >= 2, `${yearList.join(', ')}; makeup years ${makeups}`);

  // 11. Requirement 59: advising reasons and standing match the records, recalculated from the
  // stored data the way the application does, and every advising student has a reason.
  const reasonOrder = Object.keys(ADVISING_REASONS);
  for (const entry of ADVISING_STUDENTS) {
    const student = students.find((item) => id(item._id) === id(entry._id));
    const stored = student?.studentProfile?.advisingReasons ?? [];
    const status = deriveAcademicStatus(await loadStatusRecords(entry._id));
    const recalculated = combineReasons(stored, status.reasons);
    const intended = [...SCENARIOS[entry.scenario].reasons].sort((a, b) => reasonOrder.indexOf(a) - reasonOrder.indexOf(b));
    check(`${entry.fullName}: advising reasons ${intended.join(', ')}`,
      stored.length > 0 && stored.join() === intended.join() && recalculated.join() === stored.join(),
      `stored ${stored.join(', ') || 'none'}; recalculated ${recalculated.join(', ') || 'none'}`);
    if (status.gpa != null) {
      check(`${entry.fullName}: standing ${status.standing}`, student?.studentProfile?.academicStanding === status.standing,
        `stored ${student?.studentProfile?.academicStanding}, GPA ${status.gpa}`);
    }
    const credited = HISTORY[entry.scenario]?.transferCredits ?? 0;
    if (credited) {
      const transferCredits = await db.collection('academic_records').countDocuments({ student: entry._id, transferCredit: true });
      check(`${entry.fullName}: semesters 1-${credited} are transfer credits`, transferCredits > 0, `${transferCredits} credits`);
    }
  }
  const habiba = (await AcademicStanding.find({ student: key('habibaMostafa') }).populate('term', 'name termStart').lean())
    .sort((a, b) => new Date(a.term.termStart) - new Date(b.term.termStart)).map((standing) => standing.standing);
  check('Habiba Mostafa: probation only in the latest term', habiba.at(-1) === 'Probation' && habiba.slice(0, -1).every((value) => value === 'Good standing'),
    habiba.join(', '));
  const ranaYears = (await listAttendedYears(key('ranaMagdy'))) ?? [];
  check('Rana Magdy: transfer credits stay off transcripts', !ranaYears.some((year) => Number(year.slice(0, 4)) < 2024), ranaYears.join(', '));

  // Wallet balances for the login sheet.
  const balances = new Map();
  for (const entry of ADVISING_STUDENTS) {
    const latest = await WalletTransaction.findOne({ student: entry._id }).sort({ seq: -1 }).lean();
    if (latest) balances.set(entry.key, latest.balanceAfterMinor / 100);
  }

  const failed = checks.filter((item) => !item.ok);
  for (const item of checks) console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}${item.ok ? '' : ` (${item.detail})`}`);
  for (const warning of warnings) console.log(`WARN  ${warning}`);
  if (failed.length) throw new Error(`${failed.length} seed verification check(s) failed.`);
  return { checks, warnings, balances };
}
