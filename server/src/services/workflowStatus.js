import ScheduleDraft from '../models/ScheduleDraft.js';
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
      .select('student term updatedAt validatedAt validatedFingerprint reviewFingerprint readyForStudentReviewAt readyForStudentReviewBy finalizedAt courses requiredCourses validationIssues')
      .sort({ updatedAt: -1, _id: -1 })
      .lean()
    : [];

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
    const stored = student.studentProfile?.scheduleStatus;
    const derivedStudent = draft && ['Not Started', 'Draft', 'Ready for Student Review'].includes(stored)
      ? { ...student, studentProfile: { ...student.studentProfile, scheduleStatus: null } } : student;
    const status = deriveWorkflowStatus(derivedStudent, draft);
    const dates = [student.updatedAt, student.studentProfile?.processedSchedule?.processedAt, draft?.updatedAt]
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
