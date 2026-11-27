import { STUDENT_MAJORS } from './majors.js';

// Study groups (requirements 28-30, 34-39) are the cohorts of normal students: for each major and
// semester, a term has study groups 1..n. Each group follows one standard schedule template, which
// picks the offering groups (lecture, tutorial, lab) its students attend. Offering group numbers
// are separate and are not limited by these counts.
export const MAX_STUDY_GROUPS = 20;

// Accepts [{ major, semester, count }]; zero or blank counts mean "no groups" and are dropped.
export function validateStudyGroups(value) {
  if (value === undefined) return { studyGroups: undefined };
  if (!Array.isArray(value)) return { error: 'Study groups must be a list.' };
  const studyGroups = [];
  const seen = new Set();
  for (const entry of value) {
    const major = entry?.major;
    const semester = Number(entry?.semester);
    const count = entry?.count === '' || entry?.count == null ? 0 : Number(entry.count);
    if (!STUDENT_MAJORS.includes(major) || !Number.isInteger(semester) || semester < 1 || semester > 10) {
      return { error: 'Each study-group row needs a valid major and a semester from 1 to 10.' };
    }
    if (!Number.isInteger(count) || count < 0 || count > MAX_STUDY_GROUPS) {
      return { error: `${major} semester ${semester} must have between 0 and ${MAX_STUDY_GROUPS} study groups.` };
    }
    const key = `${major}|${semester}`;
    if (seen.has(key)) return { error: `${major} semester ${semester} is listed more than once.` };
    seen.add(key);
    if (count > 0) studyGroups.push({ major, semester, count });
  }
  return { studyGroups };
}

export function studyGroupCount(term, major, semester) {
  return term?.studyGroups?.find((entry) => entry.major === major && entry.semester === Number(semester))?.count ?? 0;
}

const describeGroups = (count) => (count === 1 ? 'only group 1' : `groups 1–${count}`);

// An error message when a template or assignment names a study group the term doesn't define.
export function studyGroupProblem(term, major, semester, studyGroup) {
  const number = Number(studyGroup);
  if (!/^\d+$/.test(String(studyGroup ?? '').trim()) || number < 1) return 'Study group must be a whole number from 1.';
  const count = studyGroupCount(term, major, semester);
  if (!count) {
    return `${term.name} has no study groups for ${major} semester ${semester}. Add them in Academic terms first.`;
  }
  if (number > count) {
    return `${major} semester ${semester} has ${describeGroups(count)} in ${term.name}, so group ${number} doesn't exist.`;
  }
  return null;
}

// Study groups can't drop below a group that already has a template in the term (students are
// assigned through templates). `templates` are that term's { major, semester, studyGroup }.
export function studyGroupReductionProblem(studyGroups, templates) {
  for (const template of templates) {
    const count = studyGroups.find((entry) => entry.major === template.major && entry.semester === template.semester)?.count ?? 0;
    if (Number(template.studyGroup) > count) {
      return `${template.major} semester ${template.semester} has a standard schedule template for group ${template.studyGroup}, so it needs at least ${template.studyGroup} study group${Number(template.studyGroup) === 1 ? '' : 's'}.`;
    }
  }
  return null;
}

// The study groups a term needs: the larger of `base` and the highest group any template uses.
export function studyGroupsCoveringTemplates(base = [], templates = []) {
  const counts = new Map(base.map((entry) => [`${entry.major}|${entry.semester}`, entry.count]));
  for (const template of templates) {
    const key = `${template.major}|${template.semester}`;
    counts.set(key, Math.max(counts.get(key) ?? 0, Number(template.studyGroup) || 0));
  }
  return [...counts].map(([key, count]) => {
    const [major, semester] = key.split('|');
    return { major, semester: Number(semester), count };
  }).filter((entry) => entry.count > 0)
    .sort((a, b) => a.major.localeCompare(b.major) || a.semester - b.semester);
}

// The academic year starts in Winter, so regular students are in odd semesters in Winter terms and
// even semesters in Spring terms; Summer terms (retakes) have no standard study groups. Off-cycle
// (irregular) students are advising students, so the rule is strict only for study groups and
// standard schedule templates, which serve normal students.
const CYCLE = { Winter: [1, 3, 5, 7, 9], Spring: [2, 4, 6, 8, 10], Summer: [] };

export const termSemesters = (season) => CYCLE[season] ?? [];
export const isOnCycle = (season, semester) => termSemesters(season).includes(Number(semester));

export function cycleDescription(season) {
  if (season === 'Summer') return 'Summer terms have no standard study groups';
  return `${season} terms run the ${season === 'Winter' ? 'odd' : 'even'} semesters (${termSemesters(season).join(', ')})`;
}

// Study-group rows for semesters the term's season doesn't run. Rows the term already had (older
// data) stay allowed, so they can still be kept or cleared.
export function offCycleStudyGroupProblem(studyGroups, season, previous = []) {
  const had = new Set(previous.filter((entry) => entry.count > 0).map((entry) => `${entry.major}|${entry.semester}`));
  const wrong = studyGroups.find((entry) => entry.count > 0 && !isOnCycle(season, entry.semester)
    && !had.has(`${entry.major}|${entry.semester}`));
  return wrong ? `${cycleDescription(season)}, so ${wrong.major} semester ${wrong.semester} can't have study groups.` : null;
}
