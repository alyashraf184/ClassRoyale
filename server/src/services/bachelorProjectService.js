import mongoose from 'mongoose';
import User from '../models/User.js';
import ScheduleDraft from '../models/ScheduleDraft.js';
import Term from '../models/Term.js';
import { buildAdvisingStudentOverview } from './advisingStudentOverview.js';
import {
  assessBachelorProjectCourseMix,
  bachelorProjectCourseIssueMessage,
  MAX_BACHELOR_PROJECT_CORE_COURSES,
  MAX_BACHELOR_PROJECT_COURSES,
  MAX_BACHELOR_PROJECT_HUMANITIES_COURSES,
} from './bachelorProjectRules.js';

const PROJECT_SEASONS = ['Winter', 'Spring'];

function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}

async function loadContext(studentId, session = null) {
  if (!mongoose.isValidObjectId(studentId)) return null;
  let studentQuery = User.findOne({ _id: studentId, role: 'advising_student' })
    .select('fullName studentProfile.studentId studentProfile.major studentProfile.currentSemester');
  if (session) studentQuery = studentQuery.session(session);
  const student = await studentQuery.lean();
  if (!student) return null;

  let draftQuery = ScheduleDraft.findOne({ student: student._id, finalizedAt: null }).sort({ updatedAt: -1, _id: -1 });
  if (session) draftQuery = draftQuery.session(session);
  const draft = await draftQuery;
  if (!draft) return null;

  let termQuery = Term.findById(draft.term).select('name season year');
  if (session) termQuery = termQuery.session(session);
  const [term, overview] = await Promise.all([
    termQuery.lean(),
    buildAdvisingStudentOverview(student._id),
  ]);
  if (!overview) return null;
  const courseMix = await assessBachelorProjectCourseMix(draft.courses, draft, overview.creditHourAllowance, session);
  return { student, draft, term, overview, courseMix };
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
    eligibility: context.overview.bachelorProjectEligibility,
    draft: {
      id: context.draft._id,
      revision: context.draft.updatedAt.toISOString(),
      term: context.term ? { name: context.term.name, season: context.term.season, year: context.term.year } : null,
      bachelorProject: context.draft.bachelorProject ?? null,
    },
    courseLimits: {
      maximumCourses: MAX_BACHELOR_PROJECT_COURSES,
      maximumCoreCourses: MAX_BACHELOR_PROJECT_CORE_COURSES,
      maximumHumanitiesCourses: MAX_BACHELOR_PROJECT_HUMANITIES_COURSES,
      ...context.courseMix,
    },
  };
}

export async function getBachelorProjectSelection(studentId) {
  const context = await loadContext(studentId);
  return context ? responseFor(context) : null;
}

export async function saveBachelorProjectSelection(studentId, { revision, season }) {
  if (!mongoose.isValidObjectId(studentId)) fail('Open advising draft not found.', 404);
  if (typeof revision !== 'string' || !revision) fail('A draft revision is required.');
  if (season !== null && !PROJECT_SEASONS.includes(season)) {
    fail('Choose Winter, Spring, or no bachelor project.');
  }

  return mongoose.connection.transaction(async (session) => {
    const context = await loadContext(studentId, session);
    if (!context) fail('Open advising draft not found.', 404);
    const { draft, term, overview } = context;
    if (draft.updatedAt.toISOString() !== revision) fail('The draft changed. Refresh before editing.', 409);

    if (season !== null) {
      if (overview.bachelorProjectEligibility.eligible !== true) {
        fail(overview.bachelorProjectEligibility.reason || 'This student is not eligible for the bachelor project.', 409);
      }
      if (!term) fail('The draft term is unavailable.', 409);
      const courseIssue = bachelorProjectCourseIssueMessage(context.courseMix);
      if (courseIssue) fail(courseIssue, 409);
    }

    const currentSeason = draft.bachelorProject?.season ?? null;
    if (currentSeason === season) {
      return { draftId: draft._id, revision: draft.updatedAt.toISOString(), wasReadyForReview: false, changed: false };
    }

    const wasReadyForReview = Boolean(draft.readyForStudentReviewAt);
    const bachelorProject = season === null ? null : { season, selectedAt: new Date() };
    const result = await ScheduleDraft.updateOne({
      _id: draft._id, updatedAt: draft.updatedAt, finalizedAt: null,
    }, { $set: { bachelorProject } }, { session, runValidators: true });
    if (!result.matchedCount) fail('The draft changed. Refresh before editing.', 409);
    const updated = await ScheduleDraft.findById(draft._id).select('updatedAt').session(session);
    return { draftId: draft._id, revision: updated.updatedAt.toISOString(), wasReadyForReview, changed: true };
  });
}
