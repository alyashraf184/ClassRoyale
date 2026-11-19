import mongoose from 'mongoose';
import AdvisingRequest from '../models/AdvisingRequest.js';
import AcademicRecord from '../models/AcademicRecord.js';
import Course from '../models/Course.js';
import CourseOffering from '../models/CourseOffering.js';
import MandatoryCourseRemoval from '../models/MandatoryCourseRemoval.js';
import MandatoryCourseRemovalRequest from '../models/MandatoryCourseRemovalRequest.js';
import ScheduleDraft from '../models/ScheduleDraft.js';
import User from '../models/User.js';
import AdvisorMembership from '../models/AdvisorMembership.js';
import { buildAcademicHistory, termOrderOf } from './academicHistoryService.js';
import { buildMandatoryCandidates } from './mandatoryCandidatesService.js';
import { SLOT_TYPES } from './scheduleMeetings.js';

const SOURCE_MODEL = 'MandatoryCourseRemovalRequest';
const REASONS = [
  { type: 'first_makeup', label: 'Eligible for the first makeup exam',
    unavailableReason: 'Requires an unresolved failure in the regular exam.' },
  { type: 'second_makeup', label: 'Eligible for the second makeup exam',
    unavailableReason: 'Requires an unresolved first-makeup failure and one or two failed courses.' },
  { type: 'completed_hours', label: 'Defer after completing more than 157 hours',
    unavailableReason: 'Requires more than 157 completed credit hours.' },
  { type: 'restricted_course_pair', label: 'Avoid a restricted CS, Math or Physics pair in the same term',
    unavailableReason: 'Requires a course in the same CS, Math or Physics family in the proposed term.' },
];

function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}

function latestAttempt(records) {
  return [...records].sort((left, right) => (
    (termOrderOf(left) ?? -Infinity) - (termOrderOf(right) ?? -Infinity)
    || new Date(left.createdAt ?? 0) - new Date(right.createdAt ?? 0)
  )).at(-1);
}

function restrictedFamily(courseCode) {
  const match = /^\s*(CSEN|CS|MATH|PHYS[PT]?)(?=\s|\d)/i.exec(String(courseCode ?? ''));
  if (!match) return null;
  const prefix = match[1].toUpperCase();
  if (prefix.startsWith('PHYS')) return 'PHYS';
  return prefix === 'CS' ? 'CSEN' : prefix;
}

export function removalReasons(last, failedCourseCount, completedHours, courseCode, otherCodes, inTerm) {
  const failed = last?.status === 'completed' && last.grade > 4;
  const family = restrictedFamily(courseCode);
  return {
    first_makeup: Boolean(failed && (last.examPeriod ?? 'regular') === 'regular'),
    second_makeup: Boolean(failed && last.examPeriod === 'first_makeup' && failedCourseCount >= 1 && failedCourseCount <= 2),
    completed_hours: completedHours > 157,
    restricted_course_pair: Boolean(inTerm && family && otherCodes.some((code) => restrictedFamily(code) === family)),
  };
}

async function loadOptions(studentId) {
  if (!mongoose.isValidObjectId(studentId)) return null;
  const candidates = await buildMandatoryCandidates(studentId);
  if (!candidates) return null;
  const [student, history, records, draft, pendingRequests] = await Promise.all([
    User.findOne({ _id: studentId, role: 'advising_student' }).select('_id').lean(),
    buildAcademicHistory(studentId),
    AcademicRecord.find({ student: studentId })
      .select('course term termName status examPeriod grade createdAt')
      .populate({ path: 'term', select: 'season year' }).lean(),
    ScheduleDraft.findOne({ student: studentId, finalizedAt: null }).sort({ updatedAt: -1, _id: -1 }).lean(),
    MandatoryCourseRemovalRequest.find({ student: studentId, status: 'pending' }).select('course').lean(),
  ]);
  if (!student || !history) return null;

  const candidatesById = [...candidates.mandatory, ...candidates.removalApproved];
  const candidateCodes = candidatesById.map((candidate) => candidate.courseCode);
  const courses = await Course.find({ code: { $in: candidateCodes } }).select('code name').lean();
  const courseByCode = new Map(courses.map((course) => [course.code.toUpperCase(), course]));
  const recordsByCourse = new Map();
  for (const record of records) {
    const key = String(record.course);
    recordsByCourse.set(key, [...(recordsByCourse.get(key) ?? []), record]);
  }
  const failedCourseCount = candidatesById.filter((candidate) => candidate.reasons.includes('failed')).length;
  const draftCourses = draft?.courses ?? [];
  const draftedCourseCodes = new Map();
  if (draftCourses.length) {
    const draftCatalogue = await Course.find({ _id: { $in: draftCourses.map((course) => course.course) } }).select('code').lean();
    for (const course of draftCatalogue) draftedCourseCodes.set(String(course._id), course.code);
  }
  const offeredIds = new Set(draft ? (await CourseOffering.distinct('course', {
    term: draft.term, isPublished: true, course: { $in: courses.map((course) => course._id) },
  })).map(String) : []);
  const completedHours = history.summary.completedHours;
  const pendingCourseIds = new Set(pendingRequests.map((item) => String(item.course)));

  const requests = candidates.mandatory.map((candidate) => {
    const course = courseByCode.get(candidate.courseCode.toUpperCase());
    const attempts = course ? recordsByCourse.get(String(course._id)) ?? [] : [];
    const last = latestAttempt(attempts.filter((attempt) => attempt.status !== 'current'));
    const courseId = String(course?._id);
    const inTerm = offeredIds.has(courseId) || draftCourses.some((item) => String(item.course) === courseId);
    const otherCodes = draftCourses.filter((item) => String(item.course) !== courseId)
      .map((item) => draftedCourseCodes.get(String(item.course)) ?? item.courseCode);
    const available = removalReasons(last, failedCourseCount, completedHours, candidate.courseCode, otherCodes, inTerm);
    return {
      courseId: course ? String(course._id) : null,
      courseCode: candidate.courseCode,
      pendingRequest: Boolean(course && pendingCourseIds.has(String(course._id))),
      reasons: REASONS.map(({ type, label, unavailableReason }) => ({
        type,
        label,
        available: Boolean(available[type]),
        unavailableReason: available[type] ? null : unavailableReason,
      })),
    };
  });

  return {
    completedHours,
    failedCourseCount,
    courses: requests,
  };
}

export async function getMandatoryCourseRemovalRequestOptions(studentId) {
  return loadOptions(studentId);
}

export async function listMandatoryCourseRemovalRequests({
  search = '', advisorId = '', status = '', from = null, to = null,
} = {}) {
  search = search.trim();
  const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const conditions = [];
  if (search) conditions.push({
    $or: [
      { studentId: new RegExp(escapedSearch, 'i') },
      { courseCode: new RegExp(escapedSearch, 'i') },
      { 'requestedBy.fullName': new RegExp(escapedSearch, 'i') },
      { 'requestedBy.email': new RegExp(escapedSearch, 'i') },
    ],
  });
  if (advisorId) conditions.push({ 'requestedBy.user': advisorId });
  if (status) conditions.push({ status });
  if (from || to) {
    const submittedAt = {};
    if (from) submittedAt.$gte = from;
    if (to) {
      const exclusiveEnd = new Date(to);
      exclusiveEnd.setUTCDate(exclusiveEnd.getUTCDate() + 1);
      submittedAt.$lt = exclusiveEnd;
    }
    conditions.push({ createdAt: submittedAt });
  }
  const filter = conditions.length > 1 ? { $and: conditions } : conditions[0] ?? {};
  const [requests, advisorRecords] = await Promise.all([
    MandatoryCourseRemovalRequest.find(filter)
    .select('studentId studentName courseCode courseName requestedBy.fullName reasonType status createdAt')
    .sort({ createdAt: -1, _id: -1 })
    .lean(),
    MandatoryCourseRemovalRequest.aggregate([
      { $sort: { createdAt: -1, _id: -1 } },
      { $group: { _id: '$requestedBy.user', fullName: { $first: '$requestedBy.fullName' } } },
      { $sort: { fullName: 1, _id: 1 } },
    ]),
  ]);
  const advisors = advisorRecords.map((record) => ({ id: String(record._id), fullName: record.fullName }));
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
    advisors,
  };
}

export async function getMandatoryCourseRemovalRequest(requestId) {
  if (!mongoose.isValidObjectId(requestId)) return null;
  const request = await MandatoryCourseRemovalRequest.findById(requestId)
    .select('studentId studentName courseCode courseName requestedBy.fullName requestedBy.email reasonType reason status responseNote decidedByName decidedAt createdAt')
    .lean();
  if (!request) return null;
  return {
    id: String(request._id),
    student: { fullName: request.studentName, studentId: request.studentId },
    course: { code: request.courseCode, name: request.courseName },
    requestedBy: { fullName: request.requestedBy.fullName, email: request.requestedBy.email },
    reasonType: request.reasonType,
    reason: request.reason,
    status: request.status,
    responseNote: request.responseNote,
    decidedByName: request.decidedByName,
    decidedAt: request.decidedAt,
    submittedAt: request.createdAt,
  };
}

async function removeCourseFromOpenDrafts(removalRequest, session) {
  const drafts = await ScheduleDraft.find({
    student: removalRequest.student,
    finalizedAt: null,
    $or: [
      { 'courses.course': removalRequest.course },
      { requiredCourses: removalRequest.course },
    ],
  }).session(session);
  if (!drafts.length) return 0;
  const offerings = await CourseOffering.find({
    course: removalRequest.course,
    term: { $in: drafts.map((draft) => draft.term) },
  }).session(session);
  const offeringByTerm = new Map();
  for (const offering of offerings) {
    const key = String(offering.term);
    if (!offeringByTerm.has(key)) offeringByTerm.set(key, offering);
  }

  for (const draft of drafts) {
    const offering = offeringByTerm.get(String(draft.term));
    if (offering) {
      for (const draftCourse of draft.courses.filter((course) => String(course.course) === String(removalRequest.course))) {
        for (const [type, label] of SLOT_TYPES) {
          const groupNumber = draftCourse[type]?.groupNumber;
          if (!groupNumber) continue;
          const index = offering.groups.findIndex((group) => group.type === label && group.groupNumber === groupNumber);
          if (index < 0 || Number(offering.groups[index].assignedCount) < 1) continue;
          const path = `groups.${index}.assignedCount`;
          const updated = await CourseOffering.updateOne({
            _id: offering._id,
            [`groups.${index}._id`]: offering.groups[index]._id,
            [path]: { $gt: 0 },
          }, { $inc: { [path]: -1 } }, { session });
          if (!updated.matchedCount) fail('An offering group changed while removing the course. Refresh and try again.', 409);
        }
      }
    }
    const updated = await ScheduleDraft.updateOne({
      _id: draft._id,
      student: removalRequest.student,
      finalizedAt: null,
      $or: [
        { 'courses.course': removalRequest.course },
        { requiredCourses: removalRequest.course },
      ],
    }, {
      $pull: {
        courses: { course: removalRequest.course },
        requiredCourses: removalRequest.course,
      },
    }, { session });
    if (!updated.matchedCount) fail('An open draft changed while removing the course. Refresh and try again.', 409);
  }
  return drafts.length;
}

export async function decideMandatoryCourseRemovalRequest(requestId, coordinatorId, {
  decision, responseNote,
} = {}) {
  if (!mongoose.isValidObjectId(requestId)) fail('Mandatory-course removal request not found.', 404);
  if (!mongoose.isValidObjectId(coordinatorId)) fail('A valid Coordinator is required.', 401);
  if (!['approve', 'reject'].includes(decision)) fail('Choose approve or reject.');
  if (typeof responseNote !== 'string' || responseNote.trim().length < 5 || responseNote.trim().length > 500) {
    fail('Provide a response note of 5 to 500 characters.');
  }

  try {
    return await mongoose.connection.transaction(async (session) => {
      const [removalRequest, coordinator] = await Promise.all([
        MandatoryCourseRemovalRequest.findById(requestId).session(session),
        User.findOne({ _id: coordinatorId, role: 'coordinator', isActive: true })
          .select('fullName role').session(session),
      ]);
      if (!removalRequest) fail('Mandatory-course removal request not found.', 404);
      if (removalRequest.status !== 'pending') fail('This removal request has already been decided.', 409);
      if (!coordinator) fail('An active Coordinator is required.', 403);

      const decidedAt = new Date();
      const nextStatus = decision === 'approve' ? 'approved' : 'rejected';
      let updatedDraftCount = 0;
      if (decision === 'approve') {
        await MandatoryCourseRemoval.create([{
          student: removalRequest.student,
          course: removalRequest.course,
          courseCode: removalRequest.courseCode,
          status: 'approved',
          approvedBy: { user: coordinator._id, fullName: coordinator.fullName, role: coordinator.role },
          approvedAt: decidedAt,
          reason: removalRequest.reason,
          sourceModel: SOURCE_MODEL,
          sourceId: removalRequest._id,
        }], { session });
        updatedDraftCount = await removeCourseFromOpenDrafts(removalRequest, session);
      }

      removalRequest.status = nextStatus;
      removalRequest.responseNote = responseNote.trim();
      removalRequest.decidedBy = coordinator._id;
      removalRequest.decidedByName = coordinator.fullName;
      removalRequest.decidedAt = decidedAt;
      await removalRequest.save({ session });
      await AdvisingRequest.updateOne({
        sourceModel: SOURCE_MODEL,
        sourceId: removalRequest._id,
      }, {
        $set: {
          student: removalRequest.student,
          type: 'mandatory_course_removal',
          status: nextStatus,
        },
      }, { upsert: true, session, runValidators: true });

      return {
        id: String(removalRequest._id),
        status: nextStatus,
        courseCode: removalRequest.courseCode,
        updatedDraftCount,
        decidedByName: coordinator.fullName,
        decidedAt,
      };
    });
  } catch (error) {
    if (error.code === 11000) fail('An approved removal already exists for this student and course.', 409);
    throw error;
  }
}

export async function createMandatoryCourseRemovalRequest(studentId, advisorId, { courseId, reasonType, reason } = {}) {
  if (!mongoose.isValidObjectId(studentId)) fail('Advising student not found.', 404);
  if (!mongoose.isValidObjectId(advisorId)) fail('A valid Advisor is required.', 401);
  if (!mongoose.isValidObjectId(courseId)) fail('Select a valid mandatory course.');
  if (!REASONS.some((item) => item.type === reasonType)) fail('Select a valid removal reason.');
  if (typeof reason !== 'string' || reason.trim().length < 5 || reason.trim().length > 500) {
    fail('Provide a reason of 5 to 500 characters.');
  }

  const options = await loadOptions(studentId);
  if (!options) fail('Advising student not found.', 404);
  const course = options.courses.find((item) => item.courseId === String(courseId));
  if (!course) fail('Only a current mandatory-course candidate can be requested for removal.');
  if (!course.reasons.some((item) => item.type === reasonType && item.available)) {
    fail('The selected removal reason is not valid for this student and course.', 409);
  }

  const [student, advisor, membership, sourceCourse] = await Promise.all([
    User.findOne({ _id: studentId, role: 'advising_student' }).select('fullName studentProfile.studentId'),
    User.findOne({ _id: advisorId, role: 'advisor', isActive: true }).select('fullName email'),
    AdvisorMembership.exists({ advisor: advisorId, status: 'active' }),
    Course.findById(courseId).select('code name'),
  ]);
  if (!student || !sourceCourse) fail('Advising student or mandatory course not found.', 404);
  if (!advisor || !membership) fail('An active Advisor membership is required.', 403);
  if (await MandatoryCourseRemovalRequest.exists({ student: studentId, course: courseId, status: 'pending' })) {
    fail('A pending removal request already exists for this course.', 409);
  }

  const requestId = new mongoose.Types.ObjectId();
  const requestDocument = {
    _id: requestId,
    student: student._id,
    studentId: student.studentProfile?.studentId ?? null,
    studentName: student.fullName,
    course: sourceCourse._id,
    courseCode: sourceCourse.code,
    courseName: sourceCourse.name,
    requestedBy: { user: advisor._id, fullName: advisor.fullName, email: advisor.email },
    reasonType,
    reason: reason.trim(),
    status: 'pending',
  };
  try {
    await mongoose.connection.transaction(async (session) => {
      await MandatoryCourseRemovalRequest.create([requestDocument], { session });
      await AdvisingRequest.create([{
        student: student._id,
        type: 'mandatory_course_removal',
        status: 'pending',
        sourceModel: SOURCE_MODEL,
        sourceId: requestId,
      }], { session });
    });
  } catch (error) {
    if (error.code === 11000) fail('A pending removal request already exists for this course.', 409);
    throw error;
  }
  return { id: requestId, status: 'pending', courseCode: sourceCourse.code };
}
