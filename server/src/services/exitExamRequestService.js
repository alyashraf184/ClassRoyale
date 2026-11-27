import mongoose from 'mongoose';
import AdvisingRequest from '../models/AdvisingRequest.js';
import AdvisorMembership from '../models/AdvisorMembership.js';
import Course from '../models/Course.js';
import ExitExamRequest, { EXIT_EXAM_REASON_TYPES } from '../models/ExitExamRequest.js';
import User from '../models/User.js';
import { buildMandatoryCandidates } from './mandatoryCandidatesService.js';
import { notifyAdvisor } from './advisorNotificationService.js';
import { notifyStudent } from './studentNotificationService.js';
import { notifyCoordinatorsSafely } from './coordinatorNotificationService.js';

const SOURCE_MODEL = 'ExitExamRequest';

function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}

// Requirement 108. Eligibility: the student has exactly one remaining failed course (a
// mandatory candidate whose reasons include 'failed', not cleared by an approved removal)
// and no exit-exam request that is currently pending or approved for them.
//
// Requirement 109. A rejection does not block a new request, but the Advisor must be told
// it happened and why (the Coordinator's response note), since the sheet requires them to
// either place the course in a valid term or try again with a stronger explanation.
async function loadEligibility(studentId) {
  if (!mongoose.isValidObjectId(studentId)) return null;
  const [candidates, student, mostRecentRequest] = await Promise.all([
    buildMandatoryCandidates(studentId),
    User.findOne({ _id: studentId, role: 'advising_student' }).select('fullName studentProfile.studentId').lean(),
    ExitExamRequest.findOne({ student: studentId }).sort({ createdAt: -1 })
      .select('status courseCode responseNote decidedByName decidedAt').lean(),
  ]);
  if (!candidates || !student) return null;

  const activeRequest = mostRecentRequest && ['pending', 'approved'].includes(mostRecentRequest.status) ? mostRecentRequest : null;
  const lastDecision = mostRecentRequest && mostRecentRequest.status === 'rejected' ? mostRecentRequest : null;

  // Requirement 108: a failed course the student is retaking right now is not a remaining
  // failed course: it may still be passed before graduation.
  const failed = candidates.mandatory.filter((course) => course.reasons.includes('failed') && !course.currentlyEnrolled);
  let course = null;
  if (failed.length === 1) {
    const catalogueCourse = await Course.findOne({ code: failed[0].courseCode }).select('code name creditHours').lean();
    if (catalogueCourse) {
      course = {
        id: String(catalogueCourse._id), code: catalogueCourse.code, name: catalogueCourse.name,
        creditHours: catalogueCourse.creditHours,
      };
    }
  }

  let ineligibleReason = null;
  if (failed.length === 0) ineligibleReason = 'This student has no remaining failed courses.';
  else if (failed.length > 1) ineligibleReason = `This student has ${failed.length} remaining failed courses; an exit exam applies only when exactly one remains.`;
  else if (!course) ineligibleReason = 'The remaining failed course is no longer in the course catalogue.';
  else if (activeRequest) ineligibleReason = `An exit-exam request for ${activeRequest.courseCode} is already ${activeRequest.status}.`;

  return {
    student: { id: String(student._id), fullName: student.fullName, studentId: student.studentProfile?.studentId ?? null },
    eligible: !ineligibleReason,
    ineligibleReason,
    course,
    activeRequest: activeRequest ? { status: activeRequest.status, courseCode: activeRequest.courseCode } : null,
    lastDecision: lastDecision ? {
      status: lastDecision.status,
      courseCode: lastDecision.courseCode,
      responseNote: lastDecision.responseNote,
      decidedByName: lastDecision.decidedByName,
      decidedAt: lastDecision.decidedAt,
    } : null,
  };
}

export async function getExitExamRequestOptions(studentId) {
  return loadEligibility(studentId);
}

export async function createExitExamRequest(studentId, advisorId, { reasonType, explanation } = {}) {
  if (!mongoose.isValidObjectId(advisorId)) fail('A valid Advisor is required.', 401);
  if (!EXIT_EXAM_REASON_TYPES.includes(reasonType)) fail('Select a valid exit-exam reason.');
  if (typeof explanation !== 'string' || explanation.trim().length < 5 || explanation.trim().length > 500) {
    fail('Provide an explanation of 5 to 500 characters.');
  }

  const eligibility = await loadEligibility(studentId);
  if (!eligibility) fail('Advising student not found.', 404);
  if (!eligibility.eligible) fail(eligibility.ineligibleReason, 409);

  const [advisor, membership] = await Promise.all([
    User.findOne({ _id: advisorId, role: 'advisor', isActive: true }).select('fullName email'),
    AdvisorMembership.exists({ advisor: advisorId, status: 'active' }),
  ]);
  if (!advisor || !membership) fail('An active Advisor membership is required.', 403);

  const requestId = new mongoose.Types.ObjectId();
  const requestDocument = {
    _id: requestId,
    student: eligibility.student.id,
    studentId: eligibility.student.studentId,
    studentName: eligibility.student.fullName,
    course: eligibility.course.id,
    courseCode: eligibility.course.code,
    courseName: eligibility.course.name,
    requestedBy: { user: advisor._id, fullName: advisor.fullName, email: advisor.email },
    reasonType,
    explanation: explanation.trim(),
    status: 'pending',
  };
  try {
    await mongoose.connection.transaction(async (session) => {
      await ExitExamRequest.create([requestDocument], { session });
      await AdvisingRequest.create([{
        student: eligibility.student.id,
        type: 'exit_exam',
        status: 'pending',
        sourceModel: SOURCE_MODEL,
        sourceId: requestId,
      }], { session });
    });
  } catch (error) {
    if (error.code === 11000) fail('An exit-exam request is already pending or approved for this student.', 409);
    throw error;
  }
  // Requirement 120: the request awaits a Coordinator decision.
  await notifyCoordinatorsSafely({
    eventKey: `exit-exam-requested:${requestId}`,
    title: 'Exit-exam request awaiting decision',
    message: `${advisor.fullName} requested an exit exam in ${eligibility.course.code} for ${eligibility.student.fullName}${eligibility.student.studentId ? ` (${eligibility.student.studentId})` : ''}.`,
  });
  return { id: requestId, status: 'pending', courseCode: eligibility.course.code };
}

// Requirement 115: an Advising Student views the status and Coordinator response for every
// exit-exam request submitted for them, newest first (there can be more than one over time,
// since a rejection does not block a later request for the same course).
export async function listExitExamRequestsForStudent(studentId) {
  if (!mongoose.isValidObjectId(studentId)) return null;
  const student = await User.findOne({ _id: studentId, role: 'advising_student' }).select('_id');
  if (!student) return null;
  const requests = await ExitExamRequest.find({ student: studentId })
    .select('courseCode courseName reasonType explanation status responseNote decidedByName decidedAt createdAt')
    .sort({ createdAt: -1 })
    .lean();
  return {
    requests: requests.map((request) => ({
      id: String(request._id),
      courseCode: request.courseCode,
      courseName: request.courseName,
      reasonType: request.reasonType,
      explanation: request.explanation,
      status: request.status,
      responseNote: request.responseNote,
      decidedByName: request.decidedByName,
      decidedAt: request.decidedAt,
      submittedAt: request.createdAt,
    })),
  };
}

// Requirement 109: a Coordinator reviews and decides pending exit-exam requests. No
// search or filter is required by the sheet, so this is a simple status-ordered list.
export async function listExitExamRequests({ status = '' } = {}) {
  const filter = status ? { status } : {};
  const requests = await ExitExamRequest.find(filter)
    .select('studentId studentName courseCode courseName requestedBy.fullName reasonType status createdAt')
    .sort({ status: 1, createdAt: -1 })
    .lean();
  return {
    requests: requests.map((request) => ({
      id: String(request._id),
      studentId: request.studentId,
      studentName: request.studentName,
      courseCode: request.courseCode,
      courseName: request.courseName,
      requestedBy: { fullName: request.requestedBy.fullName },
      reasonType: request.reasonType,
      status: request.status,
      submittedAt: request.createdAt,
    })),
  };
}

export async function getExitExamRequest(requestId) {
  if (!mongoose.isValidObjectId(requestId)) return null;
  const request = await ExitExamRequest.findById(requestId)
    .select('studentId studentName courseCode courseName requestedBy.fullName requestedBy.email reasonType explanation status responseNote decidedByName decidedAt createdAt')
    .lean();
  if (!request) return null;
  return {
    id: String(request._id),
    student: { fullName: request.studentName, studentId: request.studentId },
    course: { code: request.courseCode, name: request.courseName },
    requestedBy: { fullName: request.requestedBy.fullName, email: request.requestedBy.email },
    reasonType: request.reasonType,
    explanation: request.explanation,
    status: request.status,
    responseNote: request.responseNote,
    decidedByName: request.decidedByName,
    decidedAt: request.decidedAt,
    submittedAt: request.createdAt,
  };
}

export async function decideExitExamRequest(requestId, coordinatorId, { decision, responseNote } = {}) {
  if (!mongoose.isValidObjectId(requestId)) fail('Exit-exam request not found.', 404);
  if (!mongoose.isValidObjectId(coordinatorId)) fail('A valid Coordinator is required.', 401);
  if (!['approve', 'reject'].includes(decision)) fail('Choose approve or reject.');
  if (typeof responseNote !== 'string' || responseNote.trim().length < 5 || responseNote.trim().length > 500) {
    fail('Provide a response note of 5 to 500 characters.');
  }

  const result = await mongoose.connection.transaction(async (session) => {
    const [exitExamRequest, coordinator] = await Promise.all([
      ExitExamRequest.findById(requestId).session(session),
      User.findOne({ _id: coordinatorId, role: 'coordinator', isActive: true }).select('fullName').session(session),
    ]);
    if (!exitExamRequest) fail('Exit-exam request not found.', 404);
    if (exitExamRequest.status !== 'pending') fail('This exit-exam request has already been decided.', 409);
    if (!coordinator) fail('An active Coordinator is required.', 403);

    const decidedAt = new Date();
    const nextStatus = decision === 'approve' ? 'approved' : 'rejected';
    exitExamRequest.status = nextStatus;
    exitExamRequest.responseNote = responseNote.trim();
    exitExamRequest.decidedBy = coordinator._id;
    exitExamRequest.decidedByName = coordinator.fullName;
    exitExamRequest.decidedAt = decidedAt;
    await exitExamRequest.save({ session });
    await AdvisingRequest.updateOne({
      sourceModel: SOURCE_MODEL,
      sourceId: exitExamRequest._id,
    }, { $set: { status: nextStatus } }, { session, runValidators: true });

    return {
      id: String(exitExamRequest._id),
      status: nextStatus,
      courseCode: exitExamRequest.courseCode,
      studentId: exitExamRequest.student,
      advisorId: exitExamRequest.requestedBy.user,
      decidedByName: coordinator.fullName,
      decidedAt,
    };
  });

  const outcomeLabel = result.status === 'approved' ? 'approved' : 'rejected';
  await Promise.all([
    notifyStudent({
      studentId: result.studentId,
      eventKey: `exit-exam-decided:${result.id}`,
      title: `Exit-exam request ${outcomeLabel}`,
      message: `Your exit-exam request for ${result.courseCode} was ${outcomeLabel} by the Coordinator.`,
    }),
    notifyAdvisor({
      advisorId: result.advisorId,
      eventKey: `exit-exam-decided-advisor:${result.id}`,
      title: `Exit-exam request ${outcomeLabel}`,
      message: `The exit-exam request you submitted for ${result.courseCode} was ${outcomeLabel}.`,
    }),
  ]);

  return { id: result.id, status: result.status, courseCode: result.courseCode, decidedByName: result.decidedByName, decidedAt: result.decidedAt };
}
