import User from '../models/User.js';
import Term from '../models/Term.js';
import ScheduleDraft from '../models/ScheduleDraft.js';
import SlotChangeRequest from '../models/SlotChangeRequest.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import MandatoryCourseRemovalRequest from '../models/MandatoryCourseRemovalRequest.js';
import ExitExamRequest from '../models/ExitExamRequest.js';
import GraduationPlan from '../models/GraduationPlan.js';
import { findSchedulingTerm } from './enrolledTerm.js';
import { getWorkflowStateMap } from './workflowStatus.js';
import { cairoDateOf } from './advisingDeadlineService.js';

const id = (value) => String(value?._id ?? value ?? '');
const dateOnly = (value) => value && Number.isFinite(new Date(value).getTime()) ? new Date(value).toISOString().slice(0, 10) : null;

export function priorityTiming(deadline, waitingSince, now = new Date()) {
  const date = dateOnly(deadline), today = cairoDateOf(now);
  const daysRemaining = date ? Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000) : null;
  const age = waitingSince ? (now - new Date(waitingSince)) / 86400000 : NaN;
  const waitingDays = Number.isFinite(age) ? Math.max(0, Math.floor(age)) : null;
  const priority = daysRemaining === null ? 'undated' : daysRemaining < 0 ? 'overdue' : daysRemaining === 0 ? 'today' : daysRemaining <= 3 ? 'urgent' : daysRemaining <= 7 ? 'soon' : 'upcoming';
  return { deadline: date, daysRemaining, waitingSince: waitingSince && Number.isFinite(new Date(waitingSince).getTime()) ? new Date(waitingSince).toISOString() : null, waitingDays, priority };
}

// Ordering uses only action ownership, recorded deadlines and time waiting, never GPA,
// academic standing, grades or student identity. Unknown dates are kept explicit.
export function buildAdvisorPriority({ actor, students, drafts = [], requests = [], states = new Map(), terms = [], schedulingTerm = null, now = new Date() }) {
  const termsById = new Map(terms.map((term) => [id(term), term]));
  const visible = students.filter((student) => student.role === 'advising_student' && student.isActive
    && (actor.role === 'coordinator' || id(student.studentProfile?.assignedAdvisor) === id(actor.id)));
  const cases = [];
  for (const student of visible) {
    const profile = student.studentProfile ?? {};
    const draft = drafts.filter((item) => id(item.student) === id(student) && !item.finalizedAt)
      .sort((a, b) => new Date(b.updatedAt ?? 0) - new Date(a.updatedAt ?? 0) || id(b).localeCompare(id(a)))[0];
    const contextTerm = draft ? termsById.get(id(draft.term)) ?? null : schedulingTerm;
    const state = states.get(id(student)) ?? { status: draft ? 'Draft' : profile.processedSchedule?.processedAt ? 'Processed' : 'Not Started' };
    const advisor = profile.assignedAdvisor?.fullName ? { id: id(profile.assignedAdvisor), fullName: profile.assignedAdvisor.fullName } : null;
    function add({ key, title, owner, waitingSince, term = contextTerm, relatedDeadline = false, action, reason }) {
      const actionable = owner === 'staff' || owner === actor.role;
      const timing = priorityTiming(term?.advisingDeadline, waitingSince, now);
      const urgency = timing.daysRemaining === null ? 'No advising deadline is recorded.' : timing.daysRemaining < 0
        ? `The advising deadline passed ${Math.abs(timing.daysRemaining)} day(s) ago; review the permitted next step.`
        : timing.daysRemaining === 0 ? 'The advising deadline is today.' : `The advising deadline is in ${timing.daysRemaining} day(s).`;
      cases.push({ id: key, title, student: { id: id(student), fullName: student.fullName, studentId: profile.studentId ?? null },
        advisor, workflowStatus: state.status, owner, actionable,
        term: term ? { id: id(term), name: term.name } : null, ...timing,
        deadlineBasis: relatedDeadline ? 'Related advising deadline; this request has no separate due date.' : 'University advising deadline',
        reason: `${reason} ${urgency}${timing.waitingDays === null ? ' Waiting time is not recorded.' : ` Open for ${timing.waitingDays} day(s).`}`,
        action: actionable ? action : null });
    }
    const pending = requests.filter((request) => id(request.student) === id(student));
    for (const request of pending) {
      const term = request.term ? termsById.get(id(request.term)) ?? null : contextTerm;
      const definitions = {
        'slot-change': ['Review slot-change request', 'staff', { kind: 'slot-change', label: 'Review student requests' }],
        'extra-hours': ['Decide extra-hours request', 'coordinator', { destination: 'requests/extra-hours', label: 'Open extra-hours queue' }],
        removal: ['Decide mandatory-course removal', 'coordinator', { destination: 'requests/removals', label: 'Open removal queue' }],
        'exit-exam': ['Decide exit-exam request', 'coordinator', { destination: 'requests/exit-exams', label: 'Open exit-exam queue' }],
        'graduation-plan': ['Decide submitted graduation plan', 'coordinator', { destination: 'requests/graduation-plans', label: 'Open graduation-plan queue' }],
      };
      const definition = definitions[request.kind];
      if (!definition) continue;
      add({ key: `${request.kind}:${id(request)}`, title: definition[0], owner: definition[1], term,
        waitingSince: request.submittedAt ?? request.createdAt, relatedDeadline: !request.term, action: definition[2],
        reason: definition[1] === 'coordinator' && actor.role === 'advisor' ? 'Waiting for a Coordinator decision.' : 'A submitted request needs your review.' });
    }
    if (pending.length || state.status === 'Processed') continue;
    let owner = 'staff', title = 'Complete schedule draft', action = { kind: 'schedule', label: 'Open schedule' };
    let reason = 'The schedule still needs staff attention.';
    if (!profile.assignedAdvisor && actor.role === 'coordinator') {
      owner = 'coordinator'; title = 'Assign an advisor'; reason = 'This active advising student has no assigned advisor.';
      action = { destination: 'students', label: 'Open student directory' };
    } else if (!draft) {
      title = 'Create schedule draft'; action = { kind: 'create-draft', label: 'Open draft creation' }; reason = 'No open draft or processed schedule is recorded.';
    } else if (['Ready for Student Review', 'Awaiting Payment Choice'].includes(state.status)) {
      owner = 'student'; title = state.status === 'Awaiting Payment Choice' ? 'Waiting for student payment choice' : 'Waiting for student schedule review';
      reason = 'The next workflow step belongs to the student.';
    } else if (['Pending Approval', 'Change Request Pending'].includes(state.status)) {
      owner = 'coordinator'; title = 'Check pending approval'; reason = 'The workflow reports an unresolved approval; check the student record.';
      action = { kind: 'schedule', label: 'Open schedule' };
    } else if (['Ready to Process', 'Deferred to Next Installment'].includes(state.status)) {
      title = 'Review schedule for processing'; reason = 'Settlement is recorded. Review remaining validation before processing.';
    }
    add({ key: `workflow:${id(student)}`, title, owner, action, reason,
      waitingSince: owner === 'student' ? draft?.readyForStudentReviewAt ?? draft?.createdAt : draft?.createdAt ?? student.createdAt });
  }
  const rank = { overdue: 0, today: 1, urgent: 2, soon: 3, upcoming: 4, undated: 5 };
  cases.sort((a, b) => Number(b.actionable) - Number(a.actionable) || rank[a.priority] - rank[b.priority]
    || (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999')
    || (b.waitingDays ?? -1) - (a.waitingDays ?? -1) || a.id.localeCompare(b.id));
  return { generatedAt: now.toISOString(), today: cairoDateOf(now), timeZone: 'Africa/Cairo',
    scope: actor.role === 'advisor' ? 'Your assigned active advising students' : 'All active advising students',
    cases, summary: { students: visible.length, actionable: cases.filter((item) => item.actionable).length,
      waiting: cases.filter((item) => !item.actionable).length,
      urgent: cases.filter((item) => item.actionable && ['overdue', 'today', 'urgent'].includes(item.priority)).length } };
}

export async function getAdvisorPriority(actor, now = new Date()) {
  const students = await User.find({ role: 'advising_student', isActive: true,
    ...(actor.role === 'advisor' ? { 'studentProfile.assignedAdvisor': actor.id } : {}) })
    .select('fullName role isActive createdAt updatedAt studentProfile.studentId studentProfile.assignedAdvisor studentProfile.processedSchedule.processedAt studentProfile.processedSchedule.term studentProfile.scheduleStatus')
    .populate('studentProfile.assignedAdvisor', 'fullName').lean();
  const ids = students.map((student) => student._id), filter = { student: { $in: ids } };
  const [drafts, slots, extra, removals, exits, plans, states, schedulingTerm] = await Promise.all([
    ScheduleDraft.find({ ...filter, finalizedAt: null }).select('student term createdAt updatedAt readyForStudentReviewAt').lean(),
    SlotChangeRequest.find({ ...filter, status: 'pending' }).select('student term createdAt').lean(),
    ExtraHoursRequest.find({ ...filter, status: 'Pending' }).select('student term createdAt').lean(),
    MandatoryCourseRemovalRequest.find({ ...filter, status: 'pending' }).select('student createdAt').lean(),
    ExitExamRequest.find({ ...filter, status: 'pending' }).select('student createdAt').lean(),
    GraduationPlan.find({ ...filter, status: 'submitted' }).select('student submittedAt createdAt').lean(),
    getWorkflowStateMap(students), findSchedulingTerm(now),
  ]);
  const requests = [ ...slots.map((row) => ({ ...row, kind: 'slot-change' })), ...extra.map((row) => ({ ...row, kind: 'extra-hours' })),
    ...removals.map((row) => ({ ...row, kind: 'removal' })), ...exits.map((row) => ({ ...row, kind: 'exit-exam' })), ...plans.map((row) => ({ ...row, kind: 'graduation-plan' })) ];
  const termIds = [...drafts.map((draft) => draft.term), ...requests.map((request) => request.term)].filter(Boolean);
  const terms = await Term.find({ _id: { $in: termIds } }).select('name advisingDeadline').lean();
  return buildAdvisorPriority({ actor, students, drafts, requests, states, schedulingTerm, terms, now });
}
