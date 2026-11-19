import mongoose from 'mongoose';
import { courseApprovals, draftCreditHours } from './draftCreditHours.js';
import Course from '../models/Course.js';
import CourseOffering from '../models/CourseOffering.js';
import ScheduleDraft from '../models/ScheduleDraft.js';
import Term from '../models/Term.js';
import User from '../models/User.js';
import { buildMandatoryCandidates } from './mandatoryCandidatesService.js';
import { buildAdvisingStudentOverview } from './advisingStudentOverview.js';
import { programForMajor } from './academicHistoryService.js';
import { SLOT_TYPES } from './scheduleMeetings.js';
import { assessBachelorProjectCourseMix, bachelorProjectCourseIssueMessage } from './bachelorProjectRules.js';

function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}

function id(value) {
  return String(value?._id ?? value);
}

function semesterNumber(value) {
  const match = /^\s*semester\s+(\d+)\s*$/i.exec(String(value ?? ''));
  const semester = match ? Number(match[1]) : null;
  return Number.isInteger(semester) && semester >= 1 && semester <= 10 ? semester : null;
}

function withSession(query, session) {
  return session ? query.session(session) : query;
}

async function loadContext(studentId, session = null) {
  if (!mongoose.isValidObjectId(studentId)) return null;
  const student = await withSession(User.findOne({ _id: studentId, role: 'advising_student' })
    .select('fullName studentProfile.studentId studentProfile.major studentProfile.currentSemester'), session).lean();
  if (!student) return null;
  const draft = await withSession(ScheduleDraft.findOne({ student: student._id, finalizedAt: null })
    .sort({ updatedAt: -1, _id: -1 }), session);
  if (!draft) return null;
  const term = await withSession(Term.findById(draft.term).select('name season year'), session).lean();
  const candidates = await buildMandatoryCandidates(student._id);
  const overview = await buildAdvisingStudentOverview(student._id);
  if (!candidates || !overview) return null;

  const approvals = await courseApprovals(draft, overview.creditHourAllowance, session);
  const candidateCodes = candidates.mandatory.map((candidate) => candidate.courseCode);
  const catalogue = await withSession(Course.find({ code: { $in: candidateCodes } })
    .select('code name creditHours recommendedSemester prerequisites offeringSeasons'), session).lean();
  const courseByCode = new Map(catalogue.map((course) => [course.code.toUpperCase(), course]));
  const candidateCourseIds = catalogue.map((course) => course._id);
  const offerings = term && candidateCourseIds.length
    ? await withSession(CourseOffering.find({ term: draft.term, course: { $in: candidateCourseIds } })
      .select('course isPublished eligibleMajors eligibleSemesters lectureSlots tutorialSlots labSlots groups'), session).lean()
    : [];
  const offeringByCourse = new Map();
  for (const offering of offerings) {
    const key = id(offering.course);
    if (!offeringByCourse.has(key)) offeringByCourse.set(key, []);
    offeringByCourse.get(key).push(offering);
  }

  const profile = student.studentProfile ?? {};
  const major = programForMajor(profile.major);
  const semester = semesterNumber(profile.currentSemester);
  const draftCourseIds = new Set(draft.courses.map((course) => id(course.course)));
  const requiredCourseIds = new Set((draft.requiredCourses ?? []).map(id));
  const draftCourseByCode = new Map(draft.courses.map((course) => [course.courseCode?.toUpperCase(), course]));
  const candidateRows = candidates.mandatory.map((candidate) => {
    const course = courseByCode.get(candidate.courseCode.toUpperCase()) ?? null;
    const existingDraftCourse = draftCourseByCode.get(candidate.courseCode.toUpperCase());
    const courseId = course ? String(course._id) : existingDraftCourse ? id(existingDraftCourse.course) : null;
    const matchingOffering = course && term && major && semester && !candidate.prerequisites.some((prerequisite) => !prerequisite.passed)
      ? (offeringByCourse.get(courseId) ?? []).find((offering) => (
        offering.isPublished
        && offering.eligibleMajors?.includes(major)
        && offering.eligibleSemesters?.includes(semester)
        && course.offeringSeasons?.includes(term.season)
      ))
      : null;
    let availabilityReason = null;
    if (!course) availabilityReason = 'The course is no longer in the catalogue.';
    else if (!term) availabilityReason = 'The draft term is unavailable.';
    else if (!major || !semester) availabilityReason = 'A recognized major and current semester are required.';
    else if (candidate.prerequisites.some((prerequisite) => !prerequisite.passed)) availabilityReason = 'One or more prerequisites have not been passed.';
    else if (!matchingOffering) availabilityReason = 'No published offering matches this term, major and semester.';
    if (matchingOffering) offeringByCourse.set(courseId, [matchingOffering, ...(offeringByCourse.get(courseId) ?? []).filter((offering) => offering._id !== matchingOffering._id)]);
    return {
      courseId,
      courseCode: candidate.courseCode,
      courseName: candidate.courseName,
      creditHours: candidate.creditHours,
      recommendedSemester: course?.recommendedSemester ?? null,
      reasons: candidate.reasons,
      prerequisites: candidate.prerequisites,
      offeringSeasons: candidate.offeringSeasons,
      approvedExtraHours: Math.min(candidate.creditHours, approvals[courseId] ?? 0),
      selected: Boolean((courseId && (draftCourseIds.has(courseId) || requiredCourseIds.has(courseId)))
        || draft.courses.some((draftCourse) => draftCourse.courseCode === candidate.courseCode)),
      available: !availabilityReason,
      availabilityReason,
    };
  });
  const candidateIdSet = new Set(candidateRows.map((candidate) => candidate.courseId).filter(Boolean));
  const selectedCourseIds = candidateRows
    .filter((candidate) => candidate.courseId && candidate.selected)
    .map((candidate) => candidate.courseId);
  const selectedCreditHours = candidateRows
    .filter((candidate) => candidate.selected)
    .reduce((sum, candidate) => sum + candidate.creditHours, 0);
  const otherDraftCreditHours = draft.courses
    .filter((course) => !candidateIdSet.has(id(course.course))
      && !candidateRows.some((candidate) => candidate.courseCode.toUpperCase() === course.courseCode?.toUpperCase()))
    .reduce((sum, course) => sum + Number(course.creditHours || 0), 0);
  const totalCreditHours = draft.courses.reduce((sum, course) => sum + Number(course.creditHours || 0), 0);
  const allowedHours = overview.creditHourAllowance.allowedHours;

  return {
    student,
    draft,
    term,
    overview,
    courseByCode,
    offeringByCourse,
    candidates: candidateRows,
    candidateIdSet,
    selectedCourseIds,
    selectionNeedsRepair: selectedCourseIds.some((courseId) => !draftCourseIds.has(courseId) || !requiredCourseIds.has(courseId)),
    selectedCreditHours,
    otherDraftCreditHours,
    otherExtraHours: draftCreditHours(draft.courses.filter((row) => !candidateIdSet.has(id(row.course))), allowedHours, approvals).extra,
    totalCreditHours,
    remainingCreditHours: draftCreditHours(draft.courses, allowedHours, approvals).remaining,
  };
}

function responseFor(context) {
  const profile = context.student.studentProfile ?? {};
  return {
    student: {
      fullName: context.student.fullName,
      studentId: profile.studentId ?? null,
      major: profile.major ?? null,
      currentSemester: profile.currentSemester ?? null,
    },
    draft: {
      term: context.term ? {
        id: context.draft.term,
        name: context.term.name,
        season: context.term.season,
        year: context.term.year,
      } : null,
      revision: context.draft.updatedAt.toISOString(),
      mandatoryCourseSelectionCompleted: context.draft.mandatoryCourseSelectionCompleted,
      selectionNeedsRepair: context.selectionNeedsRepair,
    },
    creditHourAllowance: context.overview.creditHourAllowance,
    candidates: context.candidates,
    selectedCourseIds: context.selectedCourseIds,
    selectedCreditHours: context.selectedCreditHours,
    otherDraftCreditHours: context.otherDraftCreditHours,
    otherExtraHours: context.otherExtraHours,
    totalCreditHours: context.totalCreditHours,
    remainingCreditHours: context.remainingCreditHours,
  };
}

export async function getMandatoryCourseSelection(studentId) {
  const context = await loadContext(studentId);
  return context ? responseFor(context) : null;
}

async function releaseRemovedAssignments(removedCourses, offeringByCourse, session) {
  for (const course of removedCourses) {
    const offering = (offeringByCourse.get(id(course.course)) ?? [])[0];
    if (!offering) continue;
    for (const [type, label] of SLOT_TYPES) {
      const groupNumber = course[type]?.groupNumber;
      if (!groupNumber) continue;
      const index = offering.groups.findIndex((group) => group.type === label && group.groupNumber === groupNumber);
      if (index < 0 || Number(offering.groups[index].assignedCount) < 1) continue;
      const path = `groups.${index}.assignedCount`;
      const result = await CourseOffering.updateOne({
        _id: offering._id,
        [`groups.${index}._id`]: offering.groups[index]._id,
        [path]: { $gt: 0 },
      }, { $inc: { [path]: -1 } }, { session });
      if (!result.matchedCount) fail('An offering group changed while saving. Refresh and try again.', 409);
      offering.groups[index].assignedCount -= 1;
    }
  }
}

export async function saveMandatoryCourseSelection(studentId, { revision, courseIds }) {
  if (!mongoose.isValidObjectId(studentId)) fail('Open advising draft not found.', 404);
  if (typeof revision !== 'string' || !revision) fail('A draft revision is required.');
  if (!Array.isArray(courseIds) || courseIds.some((courseId) => typeof courseId !== 'string' || !mongoose.isValidObjectId(courseId))
    || new Set(courseIds).size !== courseIds.length) {
    fail('Select a valid list of mandatory courses.');
  }

  return mongoose.connection.transaction(async (session) => {
    const context = await loadContext(studentId, session);
    if (!context) fail('Open advising draft not found.', 404);
    const { draft, candidates, candidateIdSet } = context;
    if (draft.updatedAt.toISOString() !== revision) fail('The draft changed. Refresh before editing.', 409);

    const selectedIds = new Set(courseIds);
    for (const courseId of selectedIds) {
      if (!candidateIdSet.has(courseId)) fail('Only current mandatory-course candidates can be selected.');
      const candidate = candidates.find((item) => item.courseId === courseId);
      if (!candidate?.available && !context.selectedCourseIds.includes(courseId)) {
        fail(`${candidate?.courseCode ?? 'A selected course'} is not available in this draft term.`);
      }
    }

    const allowance = context.overview.creditHourAllowance.allowedHours;
    if (selectedIds.size && allowance == null) {
      fail('The credit-hour allowance is unavailable, so the mandatory course selection cannot be checked.', 409);
    }
    const selectedCreditHours = candidates
      .filter((candidate) => selectedIds.has(candidate.courseId))
      .reduce((sum, candidate) => sum + candidate.creditHours, 0);
    const approved = context.otherExtraHours + candidates.filter((row) => selectedIds.has(row.courseId))
      .reduce((sum, row) => sum + row.approvedExtraHours, 0);
    if (selectedCreditHours + context.otherDraftCreditHours > (allowance ?? Infinity) + approved) {
      fail('Selected mandatory courses exceed the available credit-hour allowance. Select fewer courses or remove other courses first.');
    }

    const existingRequired = (draft.requiredCourses ?? []).map((courseId) => courseId);
    const requiredCandidateIds = new Set(existingRequired.map(id).filter((courseId) => candidateIdSet.has(courseId)));
    const sameSelectedIds = context.selectedCourseIds.length === selectedIds.size
      && context.selectedCourseIds.every((courseId) => selectedIds.has(courseId));
    const sameRequiredIds = requiredCandidateIds.size === selectedIds.size
      && [...selectedIds].every((courseId) => requiredCandidateIds.has(courseId));
    if (draft.mandatoryCourseSelectionCompleted && !context.selectionNeedsRepair && sameSelectedIds && sameRequiredIds) {
      return { draftId: draft._id, revision: draft.updatedAt.toISOString(), wasReadyForReview: false, changed: false };
    }

    const nextRequiredCourses = [
      ...existingRequired.filter((courseId) => !candidateIdSet.has(id(courseId))),
      ...courseIds.map((courseId) => new mongoose.Types.ObjectId(courseId)),
    ];
    const existingCoursesById = new Map(draft.courses.map((course) => [id(course.course), course]));
    const selectedCourses = courseIds.map((courseId) => {
      const existing = existingCoursesById.get(courseId);
      if (existing) return existing.toObject();
      const candidate = candidates.find((item) => item.courseId === courseId);
      const course = context.courseByCode.get(candidate.courseCode.toUpperCase());
      const offering = (context.offeringByCourse.get(courseId) ?? [])[0];
      return { course: course._id, courseCode: candidate.courseCode, courseName: candidate.courseName,
        creditHours: candidate.creditHours,
        requiredSlotTypes: SLOT_TYPES.filter(([, , field]) => offering[field] > 0).map(([type]) => type) };
    });
    const otherCourses = draft.courses.filter((course) => !candidateIdSet.has(id(course.course))).map((course) => course.toObject());
    const nextCourses = [...selectedCourses, ...otherCourses];
    if (draft.bachelorProject?.season) {
      const courseMix = await assessBachelorProjectCourseMix(nextCourses, draft, context.overview.creditHourAllowance, session);
      const courseIssue = bachelorProjectCourseIssueMessage(courseMix);
      if (courseIssue) fail(courseIssue, 409);
    }
    const removedCourses = draft.courses.filter((course) => candidateIdSet.has(id(course.course)) && !selectedIds.has(id(course.course)));
    await releaseRemovedAssignments(removedCourses, context.offeringByCourse, session);

    const wasReadyForReview = Boolean(draft.readyForStudentReviewAt);
    const result = await ScheduleDraft.updateOne({
      _id: draft._id, updatedAt: draft.updatedAt, finalizedAt: null,
    }, { $set: {
      courses: nextCourses,
      requiredCourses: nextRequiredCourses,
      mandatoryCourseSelectionCompleted: true,
    } }, { session, runValidators: true });
    if (!result.matchedCount) fail('The draft changed. Refresh before editing.', 409);
    const updated = await ScheduleDraft.findById(draft._id).select('updatedAt').session(session);
    return { draftId: draft._id, revision: updated.updatedAt.toISOString(), wasReadyForReview, changed: true };
  });
}
