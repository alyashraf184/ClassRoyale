
import CourseOffering from '../models/CourseOffering.js';
import { courseApprovals, draftCreditHours } from './draftCreditHours.js';
import Course from '../models/Course.js';
import AcademicRecord from '../models/AcademicRecord.js';
import User from '../models/User.js';
import { buildMandatoryCandidates } from './mandatoryCandidatesService.js';
import { buildAdvisingStudentOverview } from './advisingStudentOverview.js';
import { PASSING_GRADE_MAX } from './academicHistoryService.js';
import {
  isCompleteDraft,
  draftFingerprint,
  validMeeting,
} from './scheduleVisibility.js';
import { removableDraftCourses } from './eligibleDraftCourse.js';
import { SLOT_TYPES, meetingsOf } from './scheduleMeetings.js';
import { assessBachelorProjectCourseMix } from './bachelorProjectRules.js';

const id = (value) => String(value?._id ?? value);

function sameMeetings(left, right) {
  const normalize = (meetings) =>
    meetings
      .map((meeting) => ({
        day: meeting.day,
        startTime: meeting.startTime,
        endTime: meeting.endTime,
        room: meeting.room,
      }))
      .sort((a, b) =>
        JSON.stringify(a).localeCompare(JSON.stringify(b))
      );

  return JSON.stringify(normalize(left)) ===
    JSON.stringify(normalize(right));
}

function clash(first, second) {
  return (
    first.day === second.day &&
    first.startTime < second.endTime &&
    second.startTime < first.endTime
  );
}

export async function assessDraft(draft) {
  if (!draft) {
    return {
      offerings: [],
      complete: false,
      fingerprint: null,
      issues: [],
    };
  }

  const [
    offerings,
    mandatory,
    overview,
    courses,
    records,
  ] = await Promise.all([
    CourseOffering.find({
      term: draft.term?._id ?? draft.term,
      course: {
        $in: draft.courses.map((item) => item.course),
      },
    })
      .populate('course', 'code name creditHours')
      .lean(),

    buildMandatoryCandidates(draft.student),

    buildAdvisingStudentOverview(draft.student),

    Course.find({
      _id: {
        $in: draft.courses.map((item) => item.course),
      },
    })
      .select('code creditHours prerequisites')
      .lean(),

    AcademicRecord.find({
      student: draft.student,
      status: 'completed',
    })
      .select('course courseCode grade')
      .lean(),
  ]);

  const issues = [];

  // Keep existing blocking validation issues.
  for (const issue of draft.validationIssues || []) {
    if (issue.blocking !== false && issue.message) {
      issues.push(issue.message);
    }
  }

  // Follow the original mandatory-course rules.
  const missingMandatory =
    draft.mandatoryCourseSelectionCompleted === true
      ? []
      : (mandatory?.mandatory || []).filter(
          (course) =>
            !draft.courses.some(
              (item) =>
                item.courseCode?.toUpperCase() ===
                course.courseCode?.toUpperCase()
            )
        );

  for (const course of missingMandatory) {
    issues.push(
      `Required mandatory course ${course.courseCode} is missing.`
    );
  }

  // Check required courses and duplicates.
  const courseIds = new Set(
    draft.courses.map((item) => id(item.course))
  );

  for (const requiredId of draft.requiredCourses || []) {
    if (!courseIds.has(id(requiredId))) {
      issues.push('A required course is missing from the draft schedule.');
    }
  }

  if (!draft.courses.length && !draft.bachelorProject?.season) {
    issues.push('The draft schedule contains no courses.');
  }

  if (courseIds.size !== draft.courses.length) {
    issues.push('The draft schedule contains duplicate courses.');
  }

  // Use catalogue credit hours rather than draft snapshots.
  const catalogue = new Map(
    courses.map((course) => [id(course._id), course])
  );

  const allowedHours = overview?.creditHourAllowance?.allowedHours;

  const approvals = await courseApprovals(draft, overview?.creditHourAllowance);
  const credits = draftCreditHours(draft.courses.map((item) => ({
    course: id(item.course), creditHours: catalogue.get(id(item.course))?.creditHours ?? item.creditHours ?? 0,
  })), allowedHours, approvals);

  // Do not reject a schedule when allowance is unavailable.
  if (credits.exceedsAllowance) {
    issues.push(
      `Credit-hour limit exceeded: ${credits.selected} selected, ${allowedHours} allowed plus ${credits.extra} approved extra.`
    );
  }

  // Identify passed prerequisites from academic history.
  const passedCodes = new Set(
    records
      .filter(
        (record) =>
          typeof record.grade === 'number' &&
          record.grade <= PASSING_GRADE_MAX
      )
      .map((record) => record.courseCode?.trim().toUpperCase())
      .filter(Boolean)
  );

  const passedIds = new Set(
    records
      .filter(
        (record) =>
          typeof record.grade === 'number' &&
          record.grade <= PASSING_GRADE_MAX &&
          record.course
      )
      .map((record) => id(record.course))
  );

  const scheduledMeetings = [];

  for (const draftCourse of draft.courses) {
    const courseCode = draftCourse.courseCode || 'Unknown course';
    const catalogueCourse = catalogue.get(id(draftCourse.course));

    if (!catalogueCourse) {
      issues.push(`${courseCode}: course not found in the catalogue.`);
      continue;
    }

    // Prerequisite validation.
    for (const prerequisite of catalogueCourse.prerequisites || []) {
      const prerequisiteId =
        prerequisite?.course?._id ??
        prerequisite?.course ??
        null;

      const prerequisiteCode =
        typeof prerequisite === 'string'
          ? prerequisite
          : prerequisite?.code ?? prerequisite?.courseCode ?? null;

      if (prerequisiteCode) {
        const code = String(prerequisiteCode).trim().toUpperCase();

        if (!passedCodes.has(code)) {
          issues.push(
            `${courseCode}: prerequisite ${code} has not been passed.`
          );
        }
      } else if (prerequisiteId && !passedIds.has(id(prerequisiteId))) {
        issues.push(
          `${courseCode}: a required prerequisite has not been passed.`
        );
      }
    }

    // Check for a published offering.
    const offering = offerings.find(
      (item) =>
        id(item.course) === id(draftCourse.course) &&
        item.isPublished === true
    );

    if (!offering) {
      issues.push(
        `${courseCode}: no published offering is available for this term.`
      );
      continue;
    }

    // Check all lecture, tutorial and lab assignments.
    for (const [type, label, countField] of SLOT_TYPES) {
      const required = Number(offering[countField] || 0) > 0;
      const slot = draftCourse[type];

      if (required && !slot?.groupNumber) {
        issues.push(
          `${courseCode}: required ${label.toLowerCase()} slot is missing.`
        );
        continue;
      }

      if (!slot) continue;

      const group = offering.groups.find(
        (item) =>
          item.type === label &&
          item.groupNumber === slot.groupNumber
      );

      if (!group) {
        issues.push(
          `${courseCode}: selected ${label.toLowerCase()} group is unavailable.`
        );
        continue;
      }

      const selectedMeetings = meetingsOf(slot);
      const offeredMeetings = meetingsOf(group);

      // Validate times and locations.
      if (!selectedMeetings.every(validMeeting)) {
        issues.push(
          `${courseCode}: ${label.toLowerCase()} has an invalid time or location.`
        );
      }

      // Ensure assignments match published meetings.
      if (
        selectedMeetings.length !== Number(offering[countField] || 0) ||
        !sameMeetings(selectedMeetings, offeredMeetings)
      ) {
        issues.push(
          `${courseCode}: ${label.toLowerCase()} assignment does not match the published offering.`
        );
      }

      // Detect overbooked groups.
      if (
        Number(group.assignedCount) > Number(group.maxCapacity)
      ) {
        issues.push(
          `${courseCode}: ${label.toLowerCase()} group ${group.groupNumber} exceeds its capacity.`
        );
      }

      // Collect meetings to check timetable clashes.
      for (const meeting of selectedMeetings) {
        if (validMeeting(meeting)) {
          scheduledMeetings.push({
            ...meeting,
            courseCode,
            type: label,
          });
        }
      }
    }
  }

  // Detect timetable clashes.
  for (let i = 0; i < scheduledMeetings.length; i++) {
    for (let j = i + 1; j < scheduledMeetings.length; j++) {
      const first = scheduledMeetings[i];
      const second = scheduledMeetings[j];

      if (clash(first, second)) {
        issues.push(
          `Timetable clash: ${first.courseCode} ${first.type} and ${second.courseCode} ${second.type} overlap on ${first.day}.`
        );
      }
    }
  }

  // Preserve bachelor-project validation.
  const projectCourseMix = draft.bachelorProject?.season
    ? await assessBachelorProjectCourseMix(draft.courses, draft, overview?.creditHourAllowance)
    : { issues: [] };
  const bachelorProjectIssues = draft.bachelorProject?.season
    ? [
        ...(overview?.bachelorProjectEligibility?.eligible === true
          ? []
          : ['The student is no longer eligible for the bachelor project.']),
        ...projectCourseMix.issues,
      ]
    : [];

  issues.push(...bachelorProjectIssues);

  // Preserve the existing authoritative completeness check.
  const slotsComplete = isCompleteDraft(
    draft,
    offerings,
    { requireValidation: false }
  );

  // Show a fallback only when no specific issue was found.
  if (!slotsComplete && issues.length === 0) {
    issues.push(
      'The draft contains an incomplete or invalid course assignment.'
    );
  }

  const reviewerValid =
    !draft.readyForStudentReviewBy ||
    Boolean(
      await User.exists({
        _id: draft.readyForStudentReviewBy,
        role: { $in: ['advisor', 'coordinator'] },
      })
    );

  const uniqueIssues = [...new Set(issues.filter(Boolean))];

  return {
    offerings,
    reviewerValid,
    creditHours: credits,
    removableCourseCodes: removableDraftCourses(draft, mandatory?.mandatory ?? []).map((row) => row.courseCode),
    complete: slotsComplete && uniqueIssues.length === 0,
    fingerprint: draftFingerprint(draft, offerings),
    issues: uniqueIssues,
  };
}
