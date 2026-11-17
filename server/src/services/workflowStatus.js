import ScheduleDraft from '../models/ScheduleDraft.js';
import SwapRequest from '../models/SwapRequest.js';
import { deriveBlockingStep, deriveWorkflowStatus } from '../utils/workflowStatus.js';
import { hasCurrentReview } from './scheduleVisibility.js';
import { assessDraft } from './draftReviewService.js';

export async function getWorkflowStateMap(students) {
  const advisingStudents = students.filter((student) => student.role === 'advising_student');
  const drafts = advisingStudents.length
    ? await ScheduleDraft.find({
        student: { $in: advisingStudents.map((student) => student._id) },
        finalizedAt: null,
      })
      .select('student term updatedAt validatedAt validatedFingerprint reviewFingerprint readyForStudentReviewAt readyForStudentReviewBy finalizedAt courses requiredCourses validationIssues mandatoryCourseSelectionCompleted bachelorProject')
      .sort({ updatedAt: -1, _id: -1 })
      .lean()
    : [];
  const normalStudents = students.filter((student) => student.role === 'normal_student');
  const swapRequests = normalStudents.length
    ? await SwapRequest.find({
        student: { $in: normalStudents.map((student) => student._id) },
      }).select('student status updatedAt requestedAt').sort({ updatedAt: -1, _id: -1 }).lean()
    : [];
  const latestSwapRequests = new Map();
  for (const request of swapRequests) {
    if (!latestSwapRequests.has(String(request.student))) latestSwapRequests.set(String(request.student), request);
  }

  const activeDrafts = new Map();
  for (const draft of drafts) {
    if (!activeDrafts.has(String(draft.student))) {
      const assessment = await assessDraft(draft);
      activeDrafts.set(String(draft.student), {
        ...draft,
        readyForStudentReviewAt: assessment.complete && assessment.reviewerValid && hasCurrentReview(draft, assessment.offerings)
          ? draft.readyForStudentReviewAt
          : null,
      });
    }
  }

  return new Map(students.map((student) => {
    const draft = activeDrafts.get(String(student._id)) ?? null;
    const swapRequest = latestSwapRequests.get(String(student._id));
    const stored = student.studentProfile?.scheduleStatus;
    const swapStatus = swapRequest?.status === 'open'
      ? 'Swap Request Open'
      : swapRequest
        ? `Swap ${swapRequest.status.charAt(0).toUpperCase()}${swapRequest.status.slice(1)}`
        : null;
    const derivedStudent = swapStatus && student.role === 'normal_student'
      ? { ...student, studentProfile: { ...student.studentProfile, scheduleStatus: swapStatus } }
      : draft && ['Not Started', 'Draft', 'Ready for Student Review'].includes(stored)
      ? { ...student, studentProfile: { ...student.studentProfile, scheduleStatus: null } } : student;
    const status = deriveWorkflowStatus(derivedStudent, draft);
    const dates = [student.updatedAt, student.studentProfile?.processedSchedule?.processedAt, draft?.updatedAt, swapRequest?.updatedAt]
      .filter(Boolean)
      .map((date) => new Date(date));
    const lastUpdated = dates.length
      ? new Date(Math.max(...dates.map((date) => date.getTime())))
      : null;

    return [String(student._id), {
      status,
      blockingStep: deriveBlockingStep(status),
      lastUpdated,
    }];
  }));
}
