import { meetingsOf, snapshotGroup } from './scheduleMeetings.js';
import { assertScheduleHasNoClashes } from './timetableDistribution.js';
const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const id = (value) => String(value?._id ?? value);
// Study groups belong to one major and semester, so a student only swaps within their own cohort
// (CSEN and DMET share identical course sets in early semesters). `cohort` is { major, semester };
// without it, it is read from the student's own template when that is among `templates`.
export function eligibleSwapDestinations(schedule, templates, cohort = null) {
  if (!schedule?.processedAt || !schedule.term || !schedule.courses?.length) return [];
  const own = cohort ?? templates.find((template) => id(template._id) === id(schedule.templateId));
  const codes = new Set(schedule.courses.map((course) => course.courseCode));
  if ([...codes].some((code) => typeof code !== 'string' || !code.trim())) return [];
  return templates.flatMap((template) => {
    if (!template.isPublished || id(template.term) !== id(schedule.term) || id(template._id) === id(schedule.templateId) || !template.studyGroup || !template.courses?.length) return [];
    if (own && (template.major !== own.major || Number(template.semester) !== Number(own.semester))) return [];
    const courses = [];
    for (const entry of template.courses) {
      const offering = entry.courseOffering;
      const course = offering?.course;
      if (!offering || offering.isPublished !== true || id(offering.term) !== id(schedule.term) || !course?.code || !course.name || !Array.isArray(offering.groups)) return [];
      const snapshot = { courseCode: course.code, courseName: course.name };
      for (const [type, key] of [['Lecture', 'lecture'], ['Tutorial', 'tutorial'], ['Lab', 'lab']]) {
        const selected = entry[`${key}Group`];
        if (!selected) { if (offering.groups.some((group) => group.type === type)) return []; snapshot[key] = null; continue; }
        const slot = offering.groups.find((group) => group.type === type && group.groupNumber === selected);
        if (!slot || meetingsOf(slot).some((m) => !days.includes(m.day) || !time.test(m.startTime) || !time.test(m.endTime) || m.startTime >= m.endTime || !m.room)) return [];
        snapshot[key] = snapshotGroup(slot);
      }
      courses.push(snapshot);
    }
    const destinationCodes = new Set(courses.map((course) => course.courseCode));
    try { assertScheduleHasNoClashes(courses); } catch { return []; }
    if (destinationCodes.size !== courses.length || destinationCodes.size !== codes.size || [...codes].some((code) => !destinationCodes.has(code))) return [];
    return [{ id: template._id, groupNumber: template.studyGroup, courses }];
  }).sort((a, b) => a.groupNumber.localeCompare(b.groupNumber, undefined, { numeric: true }));
}
