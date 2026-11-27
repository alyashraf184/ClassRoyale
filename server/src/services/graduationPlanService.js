import mongoose from 'mongoose';
import AdvisingRequest from '../models/AdvisingRequest.js';
import AdvisorMembership from '../models/AdvisorMembership.js';
import Course from '../models/Course.js';
import ExitExamRequest from '../models/ExitExamRequest.js';
import GraduationPlan, { TERM_SLOTS } from '../models/GraduationPlan.js';
import User from '../models/User.js';
import { buildAcademicHistory } from './academicHistoryService.js';
import { calculateCreditHourAllowance } from './advisingStudentOverview.js';
import { notifyAdvisor } from './advisorNotificationService.js';
import { notifyStudent } from './studentNotificationService.js';
import { notifyCoordinatorsSafely } from './coordinatorNotificationService.js';
import { DEFAULT_CREDIT_HOUR_LIMIT, evaluatePlanAssignments } from '../validation/graduationPlanValidation.js';

function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}

// The same per-term credit-hour limit is used for all three slots: the plan is for the
// student's upcoming academic year as a whole, so bumping the semester number mid-plan for
// courses that have not actually been taken yet would assume progress that has not happened.
// When the standard allowance cannot be determined (semesters 1-2, or no GPA yet), the sheet
// gives no fallback, so a conservative default of 34 hours (the highest standard bracket) is
// used and flagged, rather than blocking plan-building entirely.
async function resolveCreditHourLimit(history) {
  const allowance = calculateCreditHourAllowance(history.student.currentSemester, history.summary.gpa);
  return {
    limit: allowance.allowedHours ?? DEFAULT_CREDIT_HOUR_LIMIT,
    isFallback: allowance.allowedHours == null,
    allowance,
  };
}

async function loadPlanBasis(studentId) {
  const history = await buildAcademicHistory(studentId);
  if (!history) return null;
  const { limit, isFallback, allowance } = await resolveCreditHourLimit(history);
  const exitExam = await ExitExamRequest.findOne({ student: studentId, status: 'approved' }).select('courseCode').lean();
  return {
    history, limit, limitIsFallback: isFallback, allowance, exitExamCourseCode: exitExam?.courseCode ?? null,
    inProgressCodes: history.current.map((course) => course.courseCode),
  };
}

// Evaluates a plan's STORED assignments. A stored assignment can go stale after it was saved:
// the course was passed or is now being taken (no longer remaining), or an exit exam was
// approved for it. Those are set aside and reported instead of failing the whole evaluation,
// so the plan can still be shown, corrected and deleted.
function evaluateStoredPlan(basis, storedAssignments) {
  const remainingCodes = new Set(basis.history.remaining.map((course) => course.code));
  const assignments = toInputAssignments(storedAssignments);
  const stale = assignments.filter((assignment) => !remainingCodes.has(assignment.courseCode) || assignment.courseCode === basis.exitExamCourseCode);
  const evaluation = evaluatePlanAssignments({
    remaining: basis.history.remaining,
    assignments: assignments.filter((assignment) => !stale.includes(assignment)),
    limit: basis.limit, exitExamCourseCode: basis.exitExamCourseCode, inProgressCodes: basis.inProgressCodes,
  });
  const staleAssignments = stale.map((assignment) => ({
    courseCode: assignment.courseCode, termSlot: assignment.termSlot,
    reason: assignment.courseCode === basis.exitExamCourseCode
      ? 'covered by an approved exit exam'
      : 'no longer a remaining course (passed or being taken now)',
  }));
  return { ...evaluation, staleAssignments, canSubmit: Boolean(evaluation.canSubmit) && staleAssignments.length === 0 };
}

function toInputAssignments(storedAssignments) {
  return storedAssignments.map((assignment) => ({ courseCode: assignment.courseCode, termSlot: assignment.termSlot }));
}

function planSummary(plan) {
  return {
    id: String(plan._id),
    status: plan.status,
    student: { fullName: plan.studentName, studentId: plan.studentId },
    advisor: { fullName: plan.advisor.fullName, email: plan.advisor.email },
    assignments: plan.assignments.map((assignment) => ({
      courseCode: assignment.courseCode, courseName: assignment.courseName,
      creditHours: assignment.creditHours, termSlot: assignment.termSlot,
    })),
    submittedAt: plan.submittedAt,
    acceptedAt: plan.acceptedAt,
    // Requirement 113: a rejected plan returns to its Advisor's drafts for correction.
    returnedForChanges: plan.status === 'draft' && plan.lastDecision?.decision === 'rejected',
    lastDecision: plan.lastDecision ? {
      decision: plan.lastDecision.decision, responseNote: plan.lastDecision.responseNote,
      decidedByName: plan.lastDecision.decidedByName, decidedAt: plan.lastDecision.decidedAt,
    } : null,
    createdAt: plan.createdAt,
    updatedAt: plan.updatedAt,
  };
}

// Requirement 103 (plus the groundwork for 104-107). Shows the Advisor's own draft for this
// student if one exists, otherwise previews what a new draft would look like (no assignments
// yet), so the eligibility table is available before a draft is even created.
export async function getGraduationPlanForAdvisor(studentId, advisorId) {
  if (!mongoose.isValidObjectId(studentId)) return null;
  const basis = await loadPlanBasis(studentId);
  if (!basis) return null;

  const plan = await GraduationPlan.findOne({ student: studentId, 'advisor.user': advisorId }).lean();
  const evaluation = evaluateStoredPlan(basis, plan?.assignments ?? []);

  return {
    student: {
      id: basis.history.student.id, fullName: basis.history.student.fullName, studentId: basis.history.student.studentId,
    },
    plan: plan ? planSummary(plan) : null,
    creditHourLimit: basis.limit,
    creditHourLimitIsFallback: basis.limitIsFallback,
    exitExamCourseCode: basis.exitExamCourseCode,
    ...evaluation,
  };
}

async function resolvedAssignments(rawAssignments, remaining) {
  const remainingByCode = new Map(remaining.map((course) => [course.code, course]));
  const codes = [...new Set(rawAssignments
    .map((assignment) => (typeof assignment?.courseCode === 'string' ? assignment.courseCode.trim().toUpperCase() : ''))
    .filter((code) => remainingByCode.has(code)))];
  const catalogueCourses = await Course.find({ code: { $in: codes } }).select('code').lean();
  const idByCode = new Map(catalogueCourses.map((course) => [course.code, course._id]));
  return rawAssignments
    .map((assignment) => {
      const code = typeof assignment?.courseCode === 'string' ? assignment.courseCode.trim().toUpperCase() : '';
      const course = remainingByCode.get(code);
      const courseId = idByCode.get(code);
      if (!course || !courseId || !TERM_SLOTS.includes(assignment?.termSlot)) return null;
      return {
        course: courseId, courseCode: code, courseName: course.name, creditHours: course.creditHours, termSlot: assignment.termSlot,
      };
    })
    .filter(Boolean);
}

async function requireActiveAdvisor(advisorId) {
  const [advisor, membership] = await Promise.all([
    User.findOne({ _id: advisorId, role: 'advisor', isActive: true }).select('fullName email'),
    AdvisorMembership.exists({ advisor: advisorId, status: 'active' }),
  ]);
  if (!advisor || !membership) fail('An active Advisor membership is required.', 403);
  return advisor;
}

// Requirement 103: create a draft graduation plan. It may start empty or with an initial
// set of assignments; either way it is saved as a private draft (requirement 106).
export async function createGraduationPlan(studentId, advisorId, { assignments = [] } = {}) {
  if (!Array.isArray(assignments)) fail('Assignments must be a list.');
  const basis = await loadPlanBasis(studentId);
  if (!basis) fail('Advising student not found.', 404);
  const advisor = await requireActiveAdvisor(advisorId);

  const evaluation = evaluatePlanAssignments({
    remaining: basis.history.remaining, assignments, limit: basis.limit, exitExamCourseCode: basis.exitExamCourseCode, inProgressCodes: basis.inProgressCodes,
  });
  if (!evaluation.isValid) fail('Please correct the highlighted assignments.', 400);

  const resolved = await resolvedAssignments(assignments, basis.history.remaining);
  if (resolved.length !== assignments.length) fail('One or more assignments reference a course that is not currently remaining for this student.');

  // One document per (student, Advisor) regardless of its status, not just while it is a
  // draft: otherwise an Advisor could start a second draft while their first plan is
  // submitted, and a later rejection (which returns that first plan to 'draft') would then
  // collide with it under the one-draft-per-Advisor rule.
  if (await GraduationPlan.exists({ student: studentId, 'advisor.user': advisorId })) {
    fail('You already have a graduation plan for this student.', 409);
  }

  try {
    const plan = await GraduationPlan.create({
      student: studentId,
      studentId: basis.history.student.studentId,
      studentName: basis.history.student.fullName,
      advisor: { user: advisor._id, fullName: advisor.fullName, email: advisor.email },
      status: 'draft',
      assignments: resolved,
    });
    return planSummary(plan);
  } catch (error) {
    if (error.code === 11000) fail('You already have a graduation plan for this student.', 409);
    throw error;
  }
}

async function findOwnDraft(planId, advisorId) {
  if (!mongoose.isValidObjectId(planId)) fail('Graduation plan not found.', 404);
  const plan = await GraduationPlan.findOne({ _id: planId, 'advisor.user': advisorId });
  if (!plan) fail('Graduation plan not found.', 404);
  return plan;
}

// Requirement 104: update a draft the Advisor created, while it is still a draft.
export async function updateGraduationPlan(planId, advisorId, { assignments } = {}) {
  if (!Array.isArray(assignments)) fail('Assignments must be a list.');
  const plan = await findOwnDraft(planId, advisorId);
  if (plan.status !== 'draft') fail('A submitted plan cannot be updated.', 409);

  const basis = await loadPlanBasis(plan.student);
  if (!basis) fail('Advising student not found.', 404);
  const evaluation = evaluatePlanAssignments({
    remaining: basis.history.remaining, assignments, limit: basis.limit, exitExamCourseCode: basis.exitExamCourseCode, inProgressCodes: basis.inProgressCodes,
  });
  if (!evaluation.isValid) fail('Please correct the highlighted assignments.', 400);

  const resolved = await resolvedAssignments(assignments, basis.history.remaining);
  if (resolved.length !== assignments.length) fail('One or more assignments reference a course that is not currently remaining for this student.');

  plan.assignments = resolved;
  await plan.save();
  return planSummary(plan);
}

// Requirement 107: submit a finalized plan. Allowed only when every remaining course is
// assigned, or when the only unassigned course is covered by an approved exit exam, with no
// other validation issues. The plan then becomes read-only while awaiting the Coordinator,
// and its existence (not its draft content) becomes visible to the Coordinator (110-113).
export async function submitGraduationPlan(planId, advisorId) {
  const plan = await findOwnDraft(planId, advisorId);
  if (plan.status !== 'draft') fail('This plan has already been submitted.', 409);

  const basis = await loadPlanBasis(plan.student);
  if (!basis) fail('Advising student not found.', 404);
  const evaluation = evaluateStoredPlan(basis, plan.assignments);
  if (evaluation.staleAssignments.length) {
    fail(`Update the plan first: ${evaluation.staleAssignments.map((item) => `${item.courseCode} is ${item.reason}`).join('; ')}.`, 409);
  }
  if (!evaluation.canSubmit) {
    const error = new Error(
      'This plan is not ready to submit: every remaining course must be assigned to a term, or '
      + 'covered by an approved exit exam, and no validation issues may remain.',
    );
    error.status = 400;
    error.details = { issues: evaluation.issues, unassigned: evaluation.unassigned };
    throw error;
  }

  const submittedAt = new Date();
  try {
    await mongoose.connection.transaction(async (session) => {
      plan.status = 'submitted';
      plan.submittedAt = submittedAt;
      await plan.save({ session });
      await AdvisingRequest.updateOne({
        sourceModel: 'GraduationPlan', sourceId: plan._id,
      }, {
        $set: { student: plan.student, type: 'graduation_plan', status: 'pending' },
      }, { upsert: true, session, runValidators: true });
    });
  } catch (error) {
    if (error.code === 11000) fail('This student already has a graduation plan awaiting a Coordinator decision.', 409);
    throw error;
  }
  // Requirement 120: the submitted plan now awaits a Coordinator decision.
  await notifyCoordinatorsSafely({
    eventKey: `graduation-plan-submitted:${plan._id}:${submittedAt.toISOString()}`,
    title: 'Graduation plan submitted',
    message: `${plan.advisor.fullName} submitted a graduation plan for ${plan.studentName}${plan.studentId ? ` (${plan.studentId})` : ''}. It awaits your decision.`,
  });
  return planSummary(plan);
}

// Requirement 105: delete a draft the Advisor created, while it is still a draft.
export async function deleteGraduationPlan(planId, advisorId) {
  const plan = await findOwnDraft(planId, advisorId);
  if (plan.status !== 'draft') fail('A submitted plan cannot be deleted.', 409);
  await GraduationPlan.deleteOne({ _id: plan._id });
  return { id: String(plan._id), deleted: true };
}

// Requirement 114: an Advising Student views their own accepted graduation plan. It is
// visible only after Coordinator acceptance - a draft, a submitted-but-undecided plan, or a
// plan that was rejected back to draft are all invisible to the student.
export async function getAcceptedGraduationPlanForStudent(studentId) {
  if (!mongoose.isValidObjectId(studentId)) return null;
  const student = await User.findOne({ _id: studentId, role: 'advising_student' }).select('_id');
  if (!student) return null;
  const plan = await GraduationPlan.findOne({ student: studentId, status: 'accepted' }).lean();
  return { plan: plan ? planSummary(plan) : null };
}

// Requirement 110: an Advisor sees the plans they submitted (and their later status),
// regardless of whether they are still awaiting a decision or already decided. Private
// drafts are never included here - only requirement 103's own-draft endpoint shows those.
export async function listGraduationPlansForAdvisor(advisorId) {
  // Requirement 110: submitted and decided plans, plus plans returned by a rejection (they are
  // drafts again but still need this Advisor's attention). Ordinary drafts stay private.
  const plans = await GraduationPlan.find({ 'advisor.user': advisorId,
    $or: [{ status: { $ne: 'draft' } }, { 'lastDecision.decision': 'rejected' }] })
    .sort({ submittedAt: -1, createdAt: -1 }).lean();
  return { plans: plans.map((plan) => planSummary(plan)) };
}

// Requirements 110-112: a Coordinator sees all submitted (and since-decided) plans, and can
// filter by status, Advisor and submission date, or search by student ID or the Advisor's
// name or GUC email. Private drafts are excluded unconditionally, not just by default.
export async function listGraduationPlans({
  search = '', advisorId = '', status = '', from = null, to = null,
} = {}) {
  search = search.trim();
  const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const conditions = [{ status: { $ne: 'draft' } }];
  if (search) conditions.push({
    $or: [
      { studentId: new RegExp(escapedSearch, 'i') },
      { 'advisor.fullName': new RegExp(escapedSearch, 'i') },
      { 'advisor.email': new RegExp(escapedSearch, 'i') },
    ],
  });
  if (advisorId) conditions.push({ 'advisor.user': advisorId });
  if (status) conditions.push({ status });
  if (from || to) {
    const submittedAt = {};
    if (from) submittedAt.$gte = from;
    if (to) {
      const exclusiveEnd = new Date(to);
      exclusiveEnd.setUTCDate(exclusiveEnd.getUTCDate() + 1);
      submittedAt.$lt = exclusiveEnd;
    }
    conditions.push({ submittedAt });
  }
  const filter = { $and: conditions };
  const [plans, advisorRecords] = await Promise.all([
    GraduationPlan.find(filter).sort({ submittedAt: -1, createdAt: -1 }).lean(),
    GraduationPlan.aggregate([
      { $match: { status: { $ne: 'draft' } } },
      { $sort: { submittedAt: -1 } },
      { $group: { _id: '$advisor.user', fullName: { $first: '$advisor.fullName' } } },
      { $sort: { fullName: 1, _id: 1 } },
    ]),
  ]);
  return {
    plans: plans.map((plan) => planSummary(plan)),
    advisors: advisorRecords.map((record) => ({ id: String(record._id), fullName: record.fullName })),
  };
}

// Requirement 110 (detail view), shared by the creating Advisor and any Coordinator. A
// Coordinator may never see a draft by guessing its id; only the creating Advisor can.
export async function getGraduationPlan(planId, { userId, role }) {
  if (!mongoose.isValidObjectId(planId)) return null;
  const plan = await GraduationPlan.findById(planId).lean();
  if (!plan) return null;
  if (role === 'coordinator') {
    if (plan.status === 'draft') return null;
  } else if (role === 'advisor') {
    if (String(plan.advisor.user) !== String(userId)) return null;
  } else {
    return null;
  }
  return planSummary(plan);
}

// Requirement 113: a Coordinator accepts or rejects a submitted plan. Acceptance confirms
// the student can finish within one year and makes the plan visible to them (114).
// Rejection returns it to 'draft' for the same Advisor to correct and resubmit, and its
// AdvisingRequest projection is removed, since a draft must never be published there.
export async function decideGraduationPlan(planId, coordinatorId, { decision, responseNote } = {}) {
  if (!mongoose.isValidObjectId(planId)) fail('Graduation plan not found.', 404);
  if (!mongoose.isValidObjectId(coordinatorId)) fail('A valid Coordinator is required.', 401);
  if (!['accept', 'reject'].includes(decision)) fail('Choose accept or reject.');
  if (typeof responseNote !== 'string' || responseNote.trim().length < 5 || responseNote.trim().length > 500) {
    fail('Provide a response note of 5 to 500 characters.');
  }

  if (decision === 'accept') {
    const submitted = await GraduationPlan.findById(planId).select('student assignments status').lean();
    if (submitted?.status === 'submitted') {
      const basis = await loadPlanBasis(submitted.student);
      const evaluation = basis ? evaluateStoredPlan(basis, submitted.assignments) : null;
      if (evaluation && !evaluation.canSubmit) {
        const reasons = [
          ...evaluation.staleAssignments.map((item) => `${item.courseCode} is ${item.reason}`),
          ...evaluation.unassigned.map((course) => `${course.code} is not assigned`),
          ...evaluation.issues,
        ];
        fail(`This plan no longer matches the student's record, so it cannot be accepted: ${reasons.join('; ')}. Reject it so the Advisor can update it.`, 409);
      }
    }
  }

  const result = await mongoose.connection.transaction(async (session) => {
    const [plan, coordinator] = await Promise.all([
      GraduationPlan.findById(planId).session(session),
      User.findOne({ _id: coordinatorId, role: 'coordinator', isActive: true }).select('fullName').session(session),
    ]);
    if (!plan) fail('Graduation plan not found.', 404);
    if (plan.status !== 'submitted') fail('This plan has already been decided or is not awaiting a decision.', 409);
    if (!coordinator) fail('An active Coordinator is required.', 403);

    const decidedAt = new Date();
    const trimmedNote = responseNote.trim();
    plan.lastDecision = {
      decision: decision === 'accept' ? 'accepted' : 'rejected',
      responseNote: trimmedNote, decidedBy: coordinator._id, decidedByName: coordinator.fullName, decidedAt,
    };
    if (decision === 'accept') {
      plan.status = 'accepted';
      plan.acceptedAt = decidedAt;
      await plan.save({ session });
      await AdvisingRequest.updateOne({
        sourceModel: 'GraduationPlan', sourceId: plan._id,
      }, { $set: { status: 'approved' } }, { session, runValidators: true });
    } else {
      plan.status = 'draft';
      plan.submittedAt = null;
      await plan.save({ session });
      await AdvisingRequest.deleteOne({ sourceModel: 'GraduationPlan', sourceId: plan._id }, { session });
    }

    return {
      planSummary: planSummary(plan), decidedByName: coordinator.fullName, decidedAt,
      studentId: plan.student, advisorId: plan.advisor.user, outcome: plan.lastDecision.decision,
    };
  });

  const outcomeLabel = result.outcome;
  // Keys include the decision time: a plan rejected and resubmitted is decided again.
  const decisionKey = `${planId}:${new Date(result.decidedAt).toISOString()}`;
  const note = responseNote.trim();
  const notifications = [notifyAdvisor({
    advisorId: result.advisorId,
    eventKey: `graduation-plan-decided-advisor:${decisionKey}`,
    title: `Graduation plan ${outcomeLabel}`,
    message: (outcomeLabel === 'accepted'
      ? 'The Coordinator accepted the graduation plan you submitted.'
      : 'The Coordinator rejected the graduation plan you submitted; it has returned to your drafts.')
      + ` Coordinator's note: ${note}`.slice(0, 600),
  })];
  // Requirement 117: the student hears about either decision. A rejected plan is a draft again,
  // so its content stays private (requirement 106); only the outcome is shared.
  notifications.push(notifyStudent({
    studentId: result.studentId,
    eventKey: `graduation-plan-decided-student:${decisionKey}`,
    title: outcomeLabel === 'accepted' ? 'Graduation plan accepted' : 'Graduation plan returned to your Advisor',
    message: outcomeLabel === 'accepted'
      ? 'Your Advisor’s graduation plan for you was accepted by the Coordinator. You can view it under Graduation plan.'
      : 'The Coordinator returned your graduation plan to your Advisor for changes. You will be notified when a plan is accepted.',
  }));
  await Promise.all(notifications.map((promise) => promise.catch((error) => console.error('Unable to send graduation-plan notification:', error.message))));

  return result.planSummary;
}
