import CourseOffering from '../models/CourseOffering.js';
import { assertScheduleHasNoClashes } from './timetableDistribution.js';
import { snapshotGroup, meetingsOf } from './scheduleMeetings.js';

// Requirements 28-30: a standard schedule template names one published offering per course and
// the lecture, tutorial and lab group of each. These helpers resolve and validate a template and
// turn it into a student's processed schedule. They are shared by the standard-schedule routes
// and the test-data seed, so both build processed schedules the same way.
export function normalizeCourses(courses) {
  if (!Array.isArray(courses)) return [];
  return courses.map((item) => ({
    courseOffering: item.courseOffering,
    lectureGroup: item.lectureGroup || null,
    tutorialGroup: item.tutorialGroup || null,
    labGroup: item.labGroup || null,
  }));
}

export async function validateTemplateCourses(courses, termId) {
  const normalized = normalizeCourses(courses);
  const seen = new Set();
  const resolved = [];

  for (const item of normalized) {
    if (!item.courseOffering) throw new Error('Every template course needs a course offering.');

    const offering = await CourseOffering.findOne({
      _id: item.courseOffering,
      term: termId,
      isPublished: true,
    }).populate('course', 'code name creditHours');

    if (!offering) {
      throw new Error('Every selected course offering must belong to the selected term and be published.');
    }

    const courseId = String(offering.course._id);
    if (seen.has(courseId)) {
      throw new Error(`Course ${offering.course.code} appears more than once in the template.`);
    }
    seen.add(courseId);

    const pickGroup = (type, groupNumber) => {
      if (!groupNumber) return null;
      const group = offering.groups.find(
        (candidate) => candidate.type === type && candidate.groupNumber === groupNumber,
      );
      if (!group) throw new Error(`${type} group ${groupNumber} is not available for ${offering.course.code}.`);
      return group;
    };

    const lecture = pickGroup('Lecture', item.lectureGroup);
    const tutorial = pickGroup('Tutorial', item.tutorialGroup);
    const lab = pickGroup('Lab', item.labGroup);

    for (const [type, selected] of [['Lecture', lecture], ['Tutorial', tutorial], ['Lab', lab]]) {
      if (offering.groups.some((g) => g.type === type) && !selected) {
        throw new Error(`Select a ${type.toLowerCase()} group for ${offering.course.code}.`);
      }
      if (selected && meetingsOf(selected).length !== offering[`${type.toLowerCase()}Slots`]) throw new Error(`Every weekly ${type.toLowerCase()} meeting must be assigned for ${offering.course.code}.`);
    }

    resolved.push({ offering, course: offering.course, lecture, tutorial, lab });
  }

  assertScheduleHasNoClashes(resolved);
  return resolved;
}

function slotSnapshot(group) {
  return snapshotGroup(group);
}

export function buildProcessedSchedule(template, resolvedCourses) {
  return resolvedCourses.map(({ offering, course, lecture, tutorial, lab }) => ({
    course: course._id,
    courseCode: course.code,
    courseName: course.name,
    creditHours: course.creditHours,
    lecture: slotSnapshot(lecture),
    tutorial: slotSnapshot(tutorial),
    lab: slotSnapshot(lab),
  }));
}
