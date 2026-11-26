import ScheduleDraft from '../models/ScheduleDraft.js';
import AdvisingRequest from '../models/AdvisingRequest.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import SwapRequest from '../models/SwapRequest.js';
import { deriveBlockingStep, deriveWorkflowStatus } from '../utils/workflowStatus.js';
import { expireDueSwapRequests } from './swapService.js';
import { hasCurrentReview } from './scheduleVisibility.js';
import { assessDraft } from './draftReviewService.js';

const DRAFT_ASSESSMENT_BATCH_SIZE = 8;

function groupRecords(records, keyFor) {
  const groups = new Map();
  for (const record of records) {
    const key = keyFor(record);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  }
  return groups;
}

export async function getWorkflowStateMap(students) {
  // Open swaps of a term that has started expire (and update the student's status) before anything reads them.
  if (students.some((student) => student.role === 'normal_student')) await expireDueSwapRequests();
  const advisingStudents = students.filter((student) => student.role === 'advising_student');
  const drafts = advisingStudents.length
    ? await ScheduleDraft.find({
        student: { $in: advisingStudents.map((student) => student._id) },
        finalizedAt: null,
      })
      .select('student term updatedAt validatedAt validatedFingerprint reviewFingerprint readyForStudentReviewAt readyForStudentReviewBy finalizedAt courses requiredCourses validationIssues mandatoryCourseSelectionCompleted bachelorProject workflowHistory.action')
      .sort({ updatedAt: -1, _id: -1 })
      .lean()
    : [];
  const studentIds = advisingStudents.map((student) => student._id);
  const [pending, settlements] = studentIds.length ? await Promise.all([
    AdvisingRequest.find({ student: { $in: studentIds }, status: 'pending' }).select('student type').lean(),
    ExtraHoursRequest.find({ student: { $in: studentIds }, term: { $in: drafts.map((draft) => draft.term) },
      status: { $in: ['Pending', 'Approved', 'Awaiting Payment Choice', 'Deferred', 'Paid'] } })
      .select('student term status').lean(),
  ]) : [[], []];
  const pendingByStudent = groupRecords(pending, (item) => String(item.student));
  const paymentsByDraft = groupRecords(settlements, (item) => String(item.student) + '/' + String(item.term));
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

  const latestDrafts = [];
  const seenStudents = new Set();
  for (const draft of drafts) {
    const studentId = String(draft.student);
    if (seenStudents.has(studentId)) continue;
    seenStudents.add(studentId);
    latestDrafts.push(draft);
  }

  const activeDrafts = new Map();
  for (let index = 0; index < latestDrafts.length; index += DRAFT_ASSESSMENT_BATCH_SIZE) {
    const assessedDrafts = await Promise.all(latestDrafts.slice(index, index + DRAFT_ASSESSMENT_BATCH_SIZE).map(async (draft) => {
      const assessment = await assessDraft(draft);
      return [String(draft.student), {
        ...draft,
        readyForStudentReviewAt: assessment.complete && assessment.reviewerValid && hasCurrentReview(draft, assessment.offerings)
          ? draft.readyForStudentReviewAt
          : null,
      }];
    }));
    for (const [studentId, draft] of assessedDrafts) activeDrafts.set(studentId, draft);
  }

  return new Map(students.map((student) => {
    const draft = activeDrafts.get(String(student._id)) ?? null;
    const swapRequest = latestSwapRequests.get(String(student._id));
    // The stored status is authoritative (swap actions update it); an open swap only fills in when a
    // student has no stored status yet. Swap statuses are capitalised ('Open', 'Withdrawn', …).
    const derivedStudent = student.role === 'normal_student' && !student.studentProfile?.scheduleStatus && swapRequest?.status === 'Open'
      ? { ...student, studentProfile: { ...student.studentProfile, scheduleStatus: 'Swap Request Open' } }
      : student;
    const status = deriveWorkflowStatus(derivedStudent, draft,
      pendingByStudent.get(String(student._id)), paymentsByDraft.get(String(student._id) + '/' + String(draft?.term)));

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
