import mongoose from 'mongoose';
import User from '../models/User.js';
import Course from '../models/Course.js';
import CourseOffering from '../models/CourseOffering.js';
import { buildAdvisingStudentOverview } from './advisingStudentOverview.js';
import ScheduleDraft from '../models/ScheduleDraft.js';
import AcademicRecord from '../models/AcademicRecord.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import { PASSING_GRADE_MAX, programForMajor } from './academicHistoryService.js';
import { assessBachelorProjectCourseMix, isListedHumanities } from './bachelorProjectRules.js';

// Requirement 83: pricing is per credit hour.
export const REPEAT_COST_PER_CREDIT_MINOR = 100000; // EGP 1,000 per hour
export const NEW_COST_PER_CREDIT_MINOR = 80000;     // EGP 800 per hour
// Requirement 83: nobody may exceed 34 total hours. Students graduating within one year (semesters
// 9 and 10) may add extra hours up to that maximum; everyone else may add at most 3 extra hours
// per term, counting each requested course's full hours.
export const MAX_TOTAL_HOURS = 34;
export const MAX_EXTRA_HOURS = 3;
export const FINAL_YEAR_FROM_SEMESTER = 9;
// Requests in these states already hold hours, so they count against the limit and their
// courses cannot be requested again.
const HOLDING_STATUSES = ['Pending', 'Approved', 'Awaiting Payment Choice', 'Paid', 'Deferred'];

const id = (value) => String(value?._id ?? value);
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const semesterNumber = (value) => {
  const match = /^(?:semester\s*)?(\d+)$/i.exec(String(value ?? '').trim());
  return match ? Number(match[1]) : null;
};

// Everything the request form needs, plus the first rule that stops a request (blocked) with a
// message saying why. When blocked, courses is empty and nothing can be submitted.
export async function getExtraHoursOptions(studentId) {
  if (!mongoose.isValidObjectId(studentId)) fail('Invalid student ID.', 400);
  const student = await User.findOne({ _id: studentId, role: 'advising_student', isActive: true })
    .select('fullName studentProfile').populate('studentProfile.processedSchedule.term', 'name').lean();
  if (!student) fail('Advising student not found or is inactive.', 404);
  const name = student.fullName;
  const profile = student.studentProfile ?? {};
  const result = (blocked, extra = {}) => ({
    student: { id: student._id, fullName: name, studentId: profile.studentId ?? null },
    term: null, courses: [], blocked, ...extra,
  });

  // Probation lowers the allowance to 75% and rules out any increase (requirement 83).
  const overview = await buildAdvisingStudentOverview(studentId);
  const allowance = overview?.creditHourAllowance;
  if (allowance?.isProbation === true || profile.academicStanding === 'Probation') {
    return result({ code: 'probation', message: `${name} is on academic probation${typeof allowance?.gpa === 'number' ? ` (GPA ${allowance.gpa.toFixed(2)})` : ''}. Probation students cannot receive extra hours.` });
  }
  if (allowance?.allowedHours == null) {
    return result({ code: 'allowance_unknown', message: `${name}'s credit-hour allowance cannot be calculated: it needs a recorded GPA and a current semester from 3 onwards. Extra hours are measured against that allowance.` });
  }

  // Extra hours are requested for the courses of an open draft, in that draft's term.
  const draft = await ScheduleDraft.findOne({ student: studentId, finalizedAt: null })
    .sort({ updatedAt: -1, _id: -1 }).populate('term', 'name season').lean();
  if (!draft) {
    const processed = profile.processedSchedule;
    return result(processed?.processedAt
      ? { code: 'processed', message: `${name}'s ${processed.term?.name ? `${processed.term.name} ` : ''}schedule is already processed. Extra hours are requested while the schedule is a draft, so reopen it first.` }
      : { code: 'no_draft', message: `${name} has no open draft schedule. Create one first: extra hours are requested for courses in the draft's term.` });
  }
  const term = { _id: draft.term._id, name: draft.term.name };

  // One request at a time per term, so the Coordinator decides on a single, complete set.
  const holding = await ExtraHoursRequest.find({ student: studentId, term: term._id, status: { $in: HOLDING_STATUSES } })
    .select('status courses.course courses.creditHours').lean();
  if (holding.some((request) => request.status === 'Pending')) {
    return result({ code: 'pending_request', message: `${name} already has a pending extra-hours request for ${term.name}. Withdraw it, or wait for the Coordinator's decision, before requesting more.` }, { term });
  }

  // Requirement 83's ceiling. The total never exceeds 34; outside the final year the extra hours
  // (every course in an approved or new request, at full hours) are capped at 3 per term.
  if (allowance.allowedHours >= MAX_TOTAL_HOURS) {
    return result({ code: 'allowance_is_max', message: `${name}'s allowance is already ${allowance.allowedHours} hours, the most any student may take, so extra hours cannot raise it.` }, { term });
  }
  const semester = semesterNumber(profile.currentSemester);
  // Requirement 60: a bachelor-project student graduates within one year, and the courses taken
  // with the project are always extra hours (up to 2 core and 2 listed humanities).
  const bachelor = Boolean(draft.bachelorProject?.season);
  const finalYear = semester >= FINAL_YEAR_FROM_SEMESTER || bachelor;
  // The total counts the draft's courses plus courses held by an approved request that are not
  // in the draft yet.
  const heldCourses = new Map();
  for (const request of holding) for (const course of request.courses) heldCourses.set(id(course.course), Math.max(heldCourses.get(id(course.course)) ?? 0, course.creditHours));
  const inDraft = new Set(draft.courses.map((course) => id(course.course)));
  const draftHours = draft.courses.reduce((sum, course) => sum + course.creditHours, 0);
  const heldOutsideDraft = [...heldCourses].filter(([course]) => !inDraft.has(course)).reduce((sum, [, hours]) => sum + hours, 0);
  const scheduledHours = draftHours + heldOutsideDraft;
  const approvedExtraHours = [...heldCourses.values()].reduce((sum, hours) => sum + hours, 0);
  // Approved extra hours raise the allowance by their courses' hours (as in the draft builder).
  const effectiveAllowance = allowance.allowedHours + approvedExtraHours;
  const remainingAllowance = Math.max(0, effectiveAllowance - scheduledHours);
  const roomToMaximum = Math.max(0, MAX_TOTAL_HOURS - scheduledHours);
  const extraHoursLeft = finalYear ? roomToMaximum : Math.max(0, MAX_EXTRA_HOURS - approvedExtraHours);
  const availableHours = Math.min(roomToMaximum, extraHoursLeft);
  const limit = MAX_TOTAL_HOURS;
  const limitRule = bachelor
    ? `${name} has a bachelor project, so they graduate within one year and may add hours up to the ${MAX_TOTAL_HOURS}-hour maximum`
    : finalYear
    ? `${name} is in semester ${semester}, so they may add hours up to the ${MAX_TOTAL_HOURS}-hour maximum`
    : `outside semesters 9 and 10 a student may add at most ${MAX_EXTRA_HOURS} extra hours per term${approvedExtraHours ? ` (${name} already has ${approvedExtraHours} approved)` : ''}, and nobody may exceed ${MAX_TOTAL_HOURS} hours in total`;
  const limits = { allowedHours: allowance.allowedHours, limit, finalYear, bachelor, draftHours, heldOutsideDraft, scheduledHours,
    approvedExtraHours, remainingAllowance, availableHours, limitRule };
  const atLimit = () => result({ code: 'at_limit', message: roomToMaximum <= 0
    ? `No extra hours are available. The schedule already has ${scheduledHours} hours${heldOutsideDraft ? ` (including ${heldOutsideDraft} from approved requests)` : ''}, and nobody may exceed ${MAX_TOTAL_HOURS}.`
    : `No extra hours are available. ${name} already has ${approvedExtraHours} approved extra hours this term, and outside semesters 9 and 10 the most is ${MAX_EXTRA_HOURS}.` }, { term, ...limits });
  const records = await AcademicRecord.find({ student: studentId }).select('course courseCode status grade').lean();
  const taken = new Set(records.map((record) => id(record.course)));
  const priced = (course, extra) => {
    const isRepeat = taken.has(id(course));
    return { _id: course._id, code: course.code, name: course.name, creditHours: course.creditHours, isRepeat,
      costPerHourMinor: isRepeat ? REPEAT_COST_PER_CREDIT_MINOR : NEW_COST_PER_CREDIT_MINOR, ...extra };
  };

  // Bachelor companions already in the draft but not yet covered by an approved request: they
  // need the request itself, and add no new hours to the schedule.
  const courses = [];
  if (bachelor) {
    const catalogue = await Course.find({ _id: { $in: draft.courses.map((course) => course.course) } }).select('code name creditHours type').lean();
    for (const course of catalogue) {
      if ((heldCourses.get(id(course)) ?? 0) >= course.creditHours) continue;
      if (course.type !== 'core' && !isListedHumanities(course)) continue;
      courses.push(priced(course, { inDraft: true, addedHours: 0, fits: scheduledHours <= MAX_TOTAL_HOURS }));
    }
  }
  if (availableHours <= 0 && !courses.some((course) => course.fits)) return atLimit();

  // Candidates: published offerings in the draft's term that are open to the student's major
  // and semester, not already in the draft or an earlier request, not passed, prerequisites met,
  // and too long for the remaining allowance. A course that still fits the allowance needs no
  // extra hours: it is added in the draft builder directly (bachelor companions excepted).
  const program = programForMajor(profile.major);
  const offerings = await CourseOffering.find({ term: term._id, isPublished: true })
    .select('course eligibleMajors eligibleSemesters')
    .populate('course', 'code name creditHours prerequisites offeringSeasons type').lean();
  if (!offerings.length && !courses.length) {
    return result({ code: 'no_offerings', message: `Nothing is published for ${term.name} yet, so there are no courses to request extra hours for.` }, { term, ...limits });
  }
  const passed = new Set(records.filter((record) => record.status === 'completed' && record.grade <= PASSING_GRADE_MAX)
    .map((record) => record.courseCode?.toUpperCase()));
  const seen = new Set();
  let withinAllowance = 0;
  for (const offering of offerings) {
    const course = offering.course;
    if (!course || seen.has(id(course))) continue;
    seen.add(id(course));
    if (!offering.eligibleMajors?.includes(program) || !offering.eligibleSemesters?.includes(semester)) continue;
    if (!course.offeringSeasons?.includes(draft.term.season)) continue;
    if (inDraft.has(id(course)) || heldCourses.has(id(course)) || passed.has(course.code.toUpperCase())) continue;
    if ((course.prerequisites ?? []).some((code) => !passed.has(code.toUpperCase()))) continue;
    if (bachelor && course.type !== 'core' && !isListedHumanities(course)) continue;
    if (!bachelor && course.creditHours <= remainingAllowance) { withinAllowance += 1; continue; }
    courses.push(priced(course, { inDraft: false, addedHours: course.creditHours, fits: course.creditHours <= availableHours }));
  }
  courses.sort((left, right) => Number(right.fits) - Number(left.fits) || left.code.localeCompare(right.code));
  if (!courses.length && withinAllowance) {
    return result({ code: 'within_allowance', message: `No extra hours are needed: ${withinAllowance === 1 ? 'the only course' : `all ${withinAllowance} courses`} ${name} could add in ${term.name} ${withinAllowance === 1 ? 'fits' : 'fit'} within the ${remainingAllowance} hours left in the allowance. Add ${withinAllowance === 1 ? 'it' : 'them'} in the draft builder.` }, { term, ...limits });
  }
  if (!courses.length) {
    return result({ code: 'no_courses', message: `${name} has no course left to add in ${term.name}: every published course open to their major and semester is already in the draft, already requested, passed, or missing a prerequisite.` }, { term, ...limits });
  }
  if (!courses.some((course) => course.fits)) {
    if (availableHours <= 0) return atLimit();
    return result({ code: 'no_course_fits', message: `Only ${availableHours} extra ${availableHours === 1 ? 'hour is' : 'hours are'} available, and every course ${name} could add in ${term.name} is longer than that.` }, { term, ...limits, courses });
  }
  return { ...result(null, { term, ...limits }), courses, withinAllowance };
}

export async function createExtraHoursRequest(advisorId, studentId, termId, requestedCourses) {
  if (!mongoose.isValidObjectId(termId)) fail('Invalid term ID provided.');
  if (!Array.isArray(requestedCourses) || !requestedCourses.length) fail('Select at least one course.');
  const options = await getExtraHoursOptions(studentId);
  if (options.blocked) fail(options.blocked.message, options.blocked.code === 'pending_request' ? 409 : 400);
  if (!options.term || id(options.term) !== String(termId)) fail('Extra hours can only be requested for the term of the open draft schedule.');

  const ids = requestedCourses.map((item) => String(item?.courseId));
  if (new Set(ids).size !== ids.length) fail('Select each course once.');
  const byId = new Map(options.courses.map((course) => [id(course), course]));
  const chosen = ids.map((courseId) => byId.get(courseId));
  if (chosen.some((course) => !course)) fail('Only courses this student can add in the draft term can be requested.');
  // Courses already in a bachelor draft are counted in the schedule; only new ones add hours.
  const hours = chosen.reduce((sum, course) => sum + course.addedHours, 0);
  if (hours > options.availableHours) {
    fail(`These courses add ${hours} hours, but only ${options.availableHours} ${options.availableHours === 1 ? 'is' : 'are'} available: ${options.limitRule}.`);
  }
  if (options.bachelor) {
    // Requirement 60: at most 4 companion courses, 2 core and 2 listed humanities.
    const draft = await ScheduleDraft.findOne({ student: studentId, finalizedAt: null }).sort({ updatedAt: -1, _id: -1 }).lean();
    const companions = [...draft.courses, ...chosen.filter((course) => !course.inDraft).map((course) => ({ course: course._id }))];
    const mix = await assessBachelorProjectCourseMix(companions);
    const problem = mix.issues.find((issue) => !issue.includes('extra hours'));
    if (problem) fail(problem);
  }

  // Re-read the catalogue so names and hours are current when the request is stored.
  const catalogue = new Map((await Course.find({ _id: { $in: ids } }).select('code name creditHours').lean()).map((course) => [id(course), course]));
  const courses = chosen.map((option) => {
    const course = catalogue.get(id(option)) ?? option;
    return { course: option._id, courseCode: course.code, courseName: course.name, creditHours: course.creditHours,
      isRepeat: option.isRepeat, costMinor: option.costPerHourMinor * course.creditHours };
  });
  return ExtraHoursRequest.create({
    student: studentId, advisor: advisorId, term: termId, courses,
    totalCreditHours: courses.reduce((sum, course) => sum + course.creditHours, 0),
    totalCostMinor: courses.reduce((sum, course) => sum + course.costMinor, 0), status: 'Pending',
  });
}
