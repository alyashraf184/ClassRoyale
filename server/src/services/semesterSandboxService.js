import User from '../models/User.js';
import Term from '../models/Term.js';
import CourseOffering from '../models/CourseOffering.js';
import ScheduleDraft from '../models/ScheduleDraft.js';
import StandardScheduleTemplate from '../models/StandardScheduleTemplate.js';
import AcademicRecord from '../models/AcademicRecord.js';
import { programForMajor, PASSING_GRADE_MAX } from './academicHistoryService.js';
import { buildAdvisingStudentOverview } from './advisingStudentOverview.js';
import { courseApprovals } from './draftCreditHours.js';
import { cairoToday } from './advisingDeadlineService.js';
import { selectVisibleSchedule, isCompleteDraft } from './scheduleVisibility.js';
import { assessDraft } from './draftReviewService.js';
import { SLOT_TYPES, meetingsOf } from './scheduleMeetings.js';

const id = (value) => String(value?._id ?? value ?? '');
const code = (value) => String(value ?? '').trim().toUpperCase();
const semesterOf = (value) => Number(/^(?:semester\s*)?(\d+)$/i.exec(String(value ?? '').trim())?.[1]) || null;
const termDTO = (term) => ({ id: id(term), name: term.name, season: term.season, year: term.year });
export const sandboxStudentDTO = (student) => ({ id: id(student), fullName: student.fullName,
  studentId: student.studentProfile?.studentId ?? null, major: student.studentProfile?.major ?? null,
  currentSemester: semesterOf(student.studentProfile?.currentSemester) });
const slotDTO = (slot) => slot ? { groupNumber: slot.groupNumber,
  meetings: meetingsOf(slot).map(({ day, startTime, endTime, room }) => ({ day, startTime, endTime, room })) } : null;
const planDTO = (schedule) => ({ courses: (schedule?.courses ?? []).map((course) => ({
  course: id(course.course), courseCode: course.courseCode, courseName: course.courseName, creditHours: course.creditHours,
  ...Object.fromEntries(SLOT_TYPES.map(([type]) => [type, slotDTO(course[type])])),
})), bachelorProject: schedule?.bachelorProject?.season ? { season: schedule.bachelorProject.season } : null });

// Same published-major-semester and passed-prerequisite criteria used by eligible courses.
// No private drafts, grades, instructor emails or internal offering flags in these DTOs.
export function sandboxOfferings(offerings, profile, records, term) {
  const major = programForMajor(profile.major), semester = semesterOf(profile.currentSemester);
  if (!major || !semester || semester > 10) return [];
  const passed = records.filter((record) => record.status === 'completed' && typeof record.grade === 'number' && record.grade <= PASSING_GRADE_MAX);
  const passedIds = new Set(passed.map((record) => id(record.course)));
  const passedCodes = new Set(passed.flatMap((record) => [code(record.courseCode), code(record.course?.code)]).filter(Boolean));
  return offerings.filter((offering) => {
    const course = offering.course;
    return course && offering.isPublished === true && id(offering.term) === id(term)
      && offering.eligibleMajors?.includes(major) && offering.eligibleSemesters?.includes(semester)
      && course.offeringSeasons?.includes(term.season)
      && !passedIds.has(id(course)) && !passedCodes.has(code(course.code))
      && (course.prerequisites ?? []).every((prerequisite) => passedCodes.has(code(prerequisite)));
  }).map((offering) => ({ id: id(offering), course: id(offering.course), courseCode: offering.course.code,
    courseName: offering.course.name, creditHours: offering.course.creditHours,
    requiredTypes: SLOT_TYPES.filter(([, , field]) => offering[field] > 0).map(([type]) => type),
    meetingCounts: Object.fromEntries(SLOT_TYPES.map(([type, , field]) => [type, offering[field] ?? 0])),
    groups: (offering.groups ?? []).map((group) => ({ type: group.type, ...slotDTO(group),
      remainingCapacity: Number.isFinite(group.maxCapacity) && Number.isFinite(group.assignedCount)
        ? Math.max(0, group.maxCapacity - group.assignedCount) : null })),
  })).sort((a, b) => a.courseCode.localeCompare(b.courseCode));
}

export function sandboxStudentFilter(actor, targetId) {
  const staff = ['advisor', 'coordinator'].includes(actor.role);
  return { _id: staff ? targetId : actor.id, isActive: true,
    role: staff ? 'advising_student' : { $in: ['normal_student', 'advising_student'] },
    ...(actor.role === 'advisor' ? { 'studentProfile.assignedAdvisor': actor.id } : {}) };
}

export async function listSandboxStudents(actor) {
  const { _id, ...filter } = sandboxStudentFilter(actor, null);
  const students = await User.find(filter).select('fullName studentProfile.studentId studentProfile.major studentProfile.currentSemester')
    .sort({ fullName: 1, _id: 1 }).lean();
  return students.map(sandboxStudentDTO);
}

export async function getSandboxContext(actor, targetId, termId, now = new Date()) {
  const student = await User.findOne(sandboxStudentFilter(actor, targetId))
    .select('fullName role studentProfile').lean();
  if (!student) return null;
  const staff = ['advisor', 'coordinator'].includes(actor.role);
  const terms = await Term.find({ termEnd: { $gte: cairoToday(now) } }).sort({ termStart: 1, _id: 1 }).lean();
  const draft = student.role === 'advising_student' ? await ScheduleDraft.findOne({ student: student._id, finalizedAt: null })
    .sort({ updatedAt: -1, _id: -1 }).lean() : null;
  if (draft?.readyForStudentReviewBy && !staff
    && !await User.exists({ _id: draft.readyForStudentReviewBy, role: { $in: ['advisor', 'coordinator'] } })) {
    draft.readyForStudentReviewAt = null;
  }
  const sourceTerms = [draft?.term, student.studentProfile?.processedSchedule?.term].filter(Boolean);
  const sources = sourceTerms.length ? await CourseOffering.find({ term: { $in: sourceTerms } }).lean() : [];
  // Review fingerprints include exactly the draft's course offerings, as assessDraft does.
  // Unrelated courses or the processed schedule's different term must not invalidate it.
  const draftCourses = new Set((draft?.courses ?? []).map((course) => id(course.course)));
  const draftSources = sources.filter((offering) => id(offering.term) === id(draft?.term) && draftCourses.has(id(offering.course)));
  // Match My schedule visibility: a review fingerprint alone is insufficient when
  // prerequisites, allowance or mandatory-course requirements have changed since review.
  if (draft && !staff) {
    const assessment = await assessDraft(draft);
    if (!assessment.complete || !assessment.reviewerValid) draft.readyForStudentReviewAt = null;
  }
  const processed = student.studentProfile?.processedSchedule;
  if (processed) {
    const published = student.role !== 'normal_student'
      || await StandardScheduleTemplate.exists({ _id: processed.templateId, isPublished: true });
    if (!published || !isCompleteDraft({ ...processed, requiredCourses: [] }, sources, { requireValidation: false })) {
      student.studentProfile.processedSchedule = null;
    }
  }
  let visible = selectVisibleSchedule(student, draft, staff, draftSources);
  const term = termId ? terms.find((item) => id(item) === String(termId))
    : terms.find((item) => id(item) === id(visible?.term)) ?? terms[0];
  if (termId && !term) return { notFound: true };
  const [offerings, records, overview] = await Promise.all([
    term ? CourseOffering.find({ term: term._id, isPublished: true })
      .populate('course', 'code name creditHours prerequisites offeringSeasons').lean() : [],
    AcademicRecord.find({ student: student._id, status: 'completed' }).select('course courseCode grade status').populate('course', 'code').lean(),
    student.role === 'advising_student' ? buildAdvisingStudentOverview(student._id) : null,
  ]);
  const approvals = term && overview ? await courseApprovals({ student: student._id, term: term._id }, overview.creditHourAllowance) : {};
  const matches = visible && term && id(visible.term) === id(term);
  return { student: sandboxStudentDTO(student), terms: terms.map(termDTO), term: term ? termDTO(term) : null,
    checkedAt: now.toISOString(), offerings: term ? sandboxOfferings(offerings, student.studentProfile ?? {}, records, term) : [],
    baseline: planDTO(matches ? visible : null),
    baselineLabel: matches ? visible.status === 'processed' ? 'Visible processed schedule' : staff ? 'Staff draft schedule' : 'Schedule ready for student review' : 'Empty starting plan',
    baselineNote: matches ? 'A copy of the schedule you may currently view. Experiments do not change it.' : 'No visible schedule for this term. Private drafts are never imported into a student Sandbox.',
    allowance: { allowed: overview?.creditHourAllowance?.allowedHours ?? null, approvedByCourse: approvals },
    availabilityMessage: !programForMajor(student.studentProfile?.major) || !semesterOf(student.studentProfile?.currentSemester) || semesterOf(student.studentProfile?.currentSemester) > 10
      ? 'A recognized major and current semester are required to find suitable offerings.' : null,
  };
}
