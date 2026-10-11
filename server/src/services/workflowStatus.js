import ScheduleDraft from '../models/ScheduleDraft.js';
import { deriveBlockingStep, deriveWorkflowStatus } from '../utils/workflowStatus.js';
import { isCompleteDraft } from './scheduleVisibility.js';

export async function getWorkflowStateMap(students) {
  const advisingStudents = students.filter((student) => student.role === 'advising_student');
  const drafts = advisingStudents.length
    ? await ScheduleDraft.find({
        student: { $in: advisingStudents.map((student) => student._id) },
        finalizedAt: null,
      })
      .select('student updatedAt readyForStudentReviewAt readyForStudentReviewBy finalizedAt courses requiredCourses validationIssues')
      .sort({ updatedAt: -1, _id: -1 })
      .lean()
    : [];

  const activeDrafts = new Map();
  for (const draft of drafts) {
    if (!activeDrafts.has(String(draft.student))) {
      activeDrafts.set(String(draft.student), {
        ...draft,
        readyForStudentReviewAt: isCompleteDraft(draft) && draft.readyForStudentReviewBy
          ? draft.readyForStudentReviewAt
          : null,
      });
    }
  }

  return new Map(students.map((student) => {
    const draft = activeDrafts.get(String(student._id)) ?? null;
    const status = deriveWorkflowStatus(student, draft);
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
