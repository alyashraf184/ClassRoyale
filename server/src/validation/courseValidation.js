import Course, { COURSE_FACULTIES, COURSE_TYPES, OFFERING_SEASONS } from '../models/Course.js';
import { STUDENT_MAJORS } from '../utils/majors.js';

export function normalizeCourseCode(value) {
  if (typeof value !== 'string') return '';
  const compact = value.trim().toUpperCase().replace(/\s+/g, '');
  const match = compact.match(/^([A-Z]{2,10})(\d{2,4})$/);
  return match ? `${match[1]} ${match[2]}` : '';
}

function wholeNumber(value, { min, max }) {
  if (value === '' || value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : null;
}

export function validateCourseFields(body = {}) {
  const fieldErrors = {};
  const value = {};

  value.code = normalizeCourseCode(body.code);
  if (!value.code) fieldErrors.code = 'Enter a course code such as CSEN 102 (letters followed by digits).';

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 150) fieldErrors.name = 'Course name is required (max 150 characters).';
  else value.name = name;

  const creditHours = wholeNumber(body.creditHours, { min: 2, max: 12 });
  if (creditHours === null) fieldErrors.creditHours = 'Credit hours must be a whole number from 2 to 12.';
  else value.creditHours = creditHours;

  if (!COURSE_TYPES.includes(body.type)) fieldErrors.type = `Type must be one of: ${COURSE_TYPES.join(', ')}.`;
  else value.type = body.type;

  if (!COURSE_FACULTIES.includes(body.faculty)) {
    fieldErrors.faculty = `Faculty/major must be one of: ${COURSE_FACULTIES.join(', ')}.`;
  } else {
    value.faculty = body.faculty;
  }

  // Programmes that include the course. Omitted or empty means only the owning faculty's programme.
  const majors = body.majors ?? [];
  if (!Array.isArray(majors) || majors.some((major) => !STUDENT_MAJORS.includes(major))) {
    fieldErrors.majors = `Programmes must be chosen from: ${STUDENT_MAJORS.join(', ')}.`;
  } else if (majors.length) {
    value.majors = STUDENT_MAJORS.filter((major) => majors.includes(major));
  } else if (value.faculty) {
    value.majors = [value.faculty];
  }

  const semester = wholeNumber(body.recommendedSemester, { min: 1, max: 10 });
  if (semester === null) fieldErrors.recommendedSemester = 'Recommended semester must be a whole number from 1 to 10.';
  else value.recommendedSemester = semester;

  const seasons = body.offeringSeasons;
  if (!Array.isArray(seasons) || !seasons.length || seasons.some((season) => !OFFERING_SEASONS.includes(season))) {
    fieldErrors.offeringSeasons = `Choose at least one offering season from: ${OFFERING_SEASONS.join(', ')}.`;
  } else {
    value.offeringSeasons = OFFERING_SEASONS.filter((season) => seasons.includes(season));
  }

  const rawPrerequisites = body.prerequisites ?? [];
  if (!Array.isArray(rawPrerequisites)) {
    fieldErrors.prerequisites = 'Prerequisites must be a list of course codes.';
  } else {
    const codes = rawPrerequisites.map(normalizeCourseCode);
    if (codes.some((code) => !code)) fieldErrors.prerequisites = 'Every prerequisite must be a valid course code.';
    else value.prerequisites = [...new Set(codes)];
  }

  return { fieldErrors, value, isValid: Object.keys(fieldErrors).length === 0 };
}

// A course must be recommended in a later semester than every course it requires, and an earlier
// semester than every course that requires it. `previousCode` is the course's current code when editing.
export async function checkSemesterOrder({ code, recommendedSemester, prerequisites }, previousCode = null) {
  const currentCode = previousCode ?? code;
  const related = await Course.find({
    $or: [{ code: { $in: prerequisites } }, { prerequisites: currentCode }],
  }).select('code recommendedSemester prerequisites').lean();

  const fieldErrors = {};
  const tooLate = related.filter((course) => prerequisites.includes(course.code)
    && course.recommendedSemester >= recommendedSemester);
  if (tooLate.length) {
    fieldErrors.prerequisites = `A prerequisite must be recommended in an earlier semester than this course (semester ${recommendedSemester}). Not earlier: ${
      tooLate.map((course) => `${course.code} (semester ${course.recommendedSemester})`).join(', ')}.`;
  }

  const tooEarly = related.filter((course) => course.code !== currentCode
    && course.prerequisites.includes(currentCode)
    && course.recommendedSemester <= recommendedSemester);
  if (tooEarly.length) {
    fieldErrors.recommendedSemester = `This course unlocks courses that must come in a later semester than semester ${recommendedSemester}. Not later: ${
      tooEarly.map((course) => `${course.code} (semester ${course.recommendedSemester})`).join(', ')}.`;
  }
  return fieldErrors;
}

// Prerequisites must exist in the catalogue, must not include the course itself and must not
// create a loop (A needs B needs A). `previousCode` is the course's current code when editing,
// so a rename is applied to the catalogue graph before checking.
export async function checkPrerequisites(prerequisites, ownCode, previousCode = null) {
  if (prerequisites.includes(ownCode)) return 'A course cannot be its own prerequisite.';
  if (!prerequisites.length) return null;

  const all = await Course.find().select('code prerequisites').lean();
  const rename = (code) => (previousCode && code === previousCode ? ownCode : code);
  const graph = new Map(all.map((course) => [rename(course.code), course.prerequisites.map(rename)]));

  const missing = prerequisites.filter((code) => !graph.has(code));
  if (missing.length) return `These prerequisites are not in the catalogue: ${missing.join(', ')}.`;

  graph.set(ownCode, prerequisites);
  const visited = new Set();
  const stack = [...prerequisites];
  while (stack.length) {
    const code = stack.pop();
    if (code === ownCode) return 'These prerequisites would create a loop: a prerequisite already depends on this course.';
    if (visited.has(code)) continue;
    visited.add(code);
    stack.push(...(graph.get(code) ?? []));
  }
  return null;
}
