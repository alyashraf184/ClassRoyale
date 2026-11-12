import CourseOffering from '../models/CourseOffering.js';
import { buildMandatoryCandidates } from './mandatoryCandidatesService.js';
import { isCompleteDraft, draftFingerprint } from './scheduleVisibility.js';
import User from '../models/User.js';
import { buildAdvisingStudentOverview } from './advisingStudentOverview.js';
import { assessBachelorProjectCourseMix } from './bachelorProjectRules.js';
export async function assessDraft(draft) {
  if (!draft) return { offerings: [], complete: false, fingerprint: null, issues: [] };
  const [offerings, mandatory, projectOverview, projectCourseMix] = await Promise.all([
    CourseOffering.find({ term: draft.term?._id ?? draft.term, course: { $in: draft.courses.map((c) => c.course) } }).populate('course', 'code name creditHours').lean(),
    buildMandatoryCandidates(draft.student),
    draft.bachelorProject?.season ? buildAdvisingStudentOverview(draft.student) : null,
    draft.bachelorProject?.season ? assessBachelorProjectCourseMix(draft.courses) : { issues: [] },
  ]);
  const missing = draft.mandatoryCourseSelectionCompleted === true
    ? []
    : (mandatory?.mandatory ?? []).filter((c) => !draft.courses.some((item) => item.courseCode === c.courseCode));
  const reviewerValid = !draft.readyForStudentReviewBy || !!await User.exists({ _id: draft.readyForStudentReviewBy, role: { $in: ['advisor', 'coordinator'] } });
  const slotsComplete = isCompleteDraft(draft, offerings, { requireValidation: false });
  const bachelorProjectIssues = draft.bachelorProject?.season
    ? [
      ...(projectOverview?.bachelorProjectEligibility.eligible === true ? [] : ['The student is no longer eligible for the bachelor project.']),
      ...projectCourseMix.issues,
    ]
    : [];
  return { offerings, reviewerValid, complete: slotsComplete && !missing.length && !bachelorProjectIssues.length, fingerprint: draftFingerprint(draft, offerings),
    issues: [...(draft.validationIssues ?? []).filter((i) => i.blocking !== false).map((i) => i.message),
      ...missing.map((c) => `Required mandatory course ${c.courseCode} is missing.`),
      ...bachelorProjectIssues,
      ...(!slotsComplete ? ['Assign every required weekly meeting from published offering groups, with valid locations and no clashes.'] : [])] };
}
