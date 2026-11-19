import { CURRICULUM, planSemester } from './curriculum.js';
import { SCHEDULING_TERM, TERMS, summerAfter, termByName, termForSemester } from './terms.js';
import { oid, rngFor } from './util.js';

const PASSING = [0.7, 1.0, 1.3, 1.7, 2.0, 2.3, 2.7, 3.0, 3.3, 3.7, 4.0];
const FAIL = 5.0;
export const PROBATION_GPA = 3.7;

// Per-scenario academic history. `gpa` is the band the cumulative GPA is tuned into (at `bandAt`
// when given, otherwise at the end). `events` change how individual courses went:
//   fail                 failed, never passed (a mandatory candidate)
//   retakeSummer         failed, passed in the following Summer
//   failRetakeFail       failed, failed again in the following Summer
//   makeup1 / makeup2    failed the regular exam, passed the first / second makeup
//   unattended           registered but not attended, never passed
//   unattendedThenPass   not attended, passed in the following Summer
//   skip                 never taken
export const HISTORY = {
  normal: { gpa: [1.3, 2.8] },
  model: { gpa: [1.8, 2.6], events: {
    'CSEN 202': 'retakeSummer', 'MATH 301': 'makeup1', 'ELCT 401': 'makeup2', 'CPS 402': 'unattendedThenPass', 'CSEN 702': 'fail' } },
  probation2: { gpa: [3.72, 3.9], events: { 'PHYST 301': 'fail', 'CSEN 401': 'fail' } },
  probation1: { gpa: [3.45, 3.6], bandAt: 'Spring 2026', events: { 'MATH 203': 'failRetakeFail', 'PHYS 202': 'failRetakeFail' } },
  rfrRejected: { gpa: [1.5, 2.6] },
  changePending: { gpa: [1.5, 2.6] },
  pendingApproval: { gpa: [2.0, 3.0], events: { 'MATH 301': 'fail' } },
  awaitingPayment: { gpa: [2.4, 3.3], events: { 'MATH 501': 'fail', 'CSEN 605': 'fail', 'DMET 501': 'fail' } },
  deferred: { gpa: [2.4, 3.3], events: { 'CSEN 701': 'fail', 'CSEN 703': 'fail', 'CSEN 704': 'fail' } },
  processed: { gpa: [1.5, 2.6] },
  reopened: { gpa: [1.5, 2.6] },
  rfrCoordinator: { gpa: [1.3, 2.4] },
  rfrAdvisor: { gpa: [1.5, 2.6] },
  incompleteLab: { gpa: [1.5, 2.6] },
  completeUnmarked: { gpa: [1.5, 2.6] },
  clash: { gpa: [1.5, 2.6], events: { 'CSEN 403': 'unattendedThenPass' } },
  readyToProcess: { gpa: [2.0, 3.0], events: { 'MATH 501': 'fail' } },
  eligibleCourses: { gpa: [2.0, 3.0], events: { 'CSEN 202': 'fail' } },
  transcriptMakeups: { gpa: [1.8, 2.8], events: { 'MATH 203': 'makeup1', 'CSEN 301': 'makeup2' } },
  noRecords: { none: true },
  planSubmitted: { gpa: [1.3, 2.4] },
  planRejectedExitPending: { gpa: [1.8, 2.8], events: { 'CSEN 704': 'fail' } },
  planDraftExitRejected: { gpa: [1.8, 2.8], events: { 'DMET 703': 'fail' } },
  bachelorEligible: { gpa: [2.0, 3.0], events: { 'ENGD 301': 'fail', 'MATH 401': 'fail' } },
  bachelorIneligible: { gpa: [2.5, 3.4], events: { 'RPW 401': 'skip', 'PHYS 202': 'fail', 'ELCT 201': 'fail', 'ENGD 301': 'fail' } },
  failedSeason: { gpa: [2.5, 3.4], events: { 'MATH 301': 'fail', 'ELCT 301': 'fail', 'PHYSP 301': 'fail' } },
  unattended: { gpa: [2.0, 3.0], events: { 'PHYS 202': 'unattended', 'ENGD 301': 'unattended' } },
  undeclared: { gpa: [2.0, 3.0] },
  noAdvisor: { gpa: [1.5, 2.6] },
  inactive: { gpa: [2.0, 3.0] },
};

const termOrder = new Map(TERMS.map((term, index) => [term.name, index]));

function cumulativeGpa(records, uptoTerm = null) {
  const limit = uptoTerm ? termOrder.get(uptoTerm) : Infinity;
  const graded = records.filter((record) => record.status === 'completed' && termOrder.get(record.termName) <= limit);
  const hours = graded.reduce((sum, record) => sum + record.creditHours, 0);
  return hours ? graded.reduce((sum, record) => sum + record.grade * record.creditHours, 0) / hours : null;
}

// The programme courses a student of `major` takes in `semester` (from their own study plan).
export function semesterCourses(major, semester) {
  return CURRICULUM.filter((entry) => entry.majors.includes(major) && planSemester(entry, major) === semester);
}

export function generateHistory(entry, courseIds, { now }) {
  const spec = HISTORY[entry.scenario] ?? HISTORY.normal;
  if (spec.none || entry.semester <= 1) return { records: [], standings: [] };
  const rng = rngFor(entry.email);
  const events = spec.events ?? {};
  const records = [];
  const record = (course, term, status, extra = {}) => {
    records.push({
      _id: oid(`record:${entry.key}:${course.code}:${term.name}:${extra.examPeriod ?? 'regular'}`),
      student: entry._id, course: courseIds.get(course.code), courseCode: course.code, courseName: course.name,
      creditHours: course.creditHours, term: term._id, termName: term.name, status,
      examPeriod: extra.examPeriod ?? 'regular', grade: extra.grade ?? null, tunable: extra.tunable ?? false,
      createdAt: new Date(`${term.termEnd}T12:00:00.000Z`),
    });
  };
  const passing = () => ({ grade: PASSING[Math.floor(rng() * PASSING.length)], tunable: true });

  for (let semester = 1; semester < entry.semester; semester += 1) {
    const term = termForSemester(entry.semester, semester);
    if (!term) continue;
    for (const course of semesterCourses(entry.major, semester)) {
      const event = events[course.code];
      const summer = summerAfter(term);
      if (event === 'skip') continue;
      if (event === 'unattended' || event === 'unattendedThenPass') record(course, term, 'unattended');
      else if (event) record(course, term, 'completed', { grade: FAIL });
      else record(course, term, 'completed', passing());
      if (event === 'retakeSummer' || event === 'unattendedThenPass') record(course, summer, 'completed', passing());
      if (event === 'failRetakeFail') record(course, summer, 'completed', { grade: FAIL });
      if (event === 'makeup1') record(course, term, 'completed', { ...passing(), examPeriod: 'first_makeup' });
      if (event === 'makeup2') {
        record(course, term, 'completed', { grade: FAIL, examPeriod: 'first_makeup' });
        record(course, term, 'completed', { ...passing(), examPeriod: 'second_makeup' });
      }
    }
  }

  // Nudge the tunable (passing) grades one step at a time until the GPA is inside the band.
  const [low, high] = spec.gpa;
  const bandTerm = spec.bandAt ?? null;
  const tunable = records.filter((item) => item.tunable && (!bandTerm || termOrder.get(item.termName) <= termOrder.get(bandTerm)));
  for (let step = 0; step < 2000 && tunable.length; step += 1) {
    const gpa = cumulativeGpa(records, bandTerm);
    if (gpa >= low && gpa <= high) break;
    const pick = tunable[Math.floor(rng() * tunable.length)];
    const index = PASSING.indexOf(pick.grade);
    if (gpa < low && index < PASSING.length - 1) pick.grade = PASSING[index + 1];
    if (gpa > high && index > 0) pick.grade = PASSING[index - 1];
  }

  // One standing per regular term studied, plus Summer 2026 (the latest ended term, which the
  // probation scan reads). GUC scale: a cumulative GPA of 3.70 or above is probation.
  const studied = new Set(records.map((item) => item.termName));
  const standingTerms = TERMS.filter((term) => termOrder.get(term.name) < termOrder.get(SCHEDULING_TERM)
    && (studied.has(term.name) || term.name === 'Summer 2026'));
  const standings = standingTerms.map((term) => {
    const gpa = cumulativeGpa(records, term.name);
    return {
      _id: oid(`standing:${entry.key}:${term.name}`), student: entry._id, term: term._id, termName: term.name,
      standing: gpa != null && gpa >= PROBATION_GPA ? 'Probation' : 'Good standing',
      createdAt: new Date(`${term.termEnd}T12:00:00.000Z`),
    };
  }).filter((standing) => standing.termName === 'Summer 2026' || cumulativeGpa(records, standing.termName) != null);

  return {
    records: records.map(({ tunable: _ignored, ...rest }) => rest),
    standings,
    gpa: cumulativeGpa(records),
  };
}

// Registered (current) records for a student's processed Winter 2026 courses.
export function currentRecords(entry, processedCourses) {
  const term = termByName(SCHEDULING_TERM);
  return processedCourses.map((course) => ({
    _id: oid(`record:${entry.key}:${course.courseCode}:${term.name}:current`),
    student: entry._id, course: course.course, courseCode: course.courseCode, courseName: course.courseName,
    creditHours: course.creditHours, term: term._id, termName: term.name, status: 'current', examPeriod: 'regular', grade: null,
  }));
}

export const isPassed = (records, code) => records.some((record) => record.courseCode === code
  && record.status === 'completed' && record.grade <= 4.0);
