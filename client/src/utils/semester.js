// Student profiles store the semester as text such as "Semester 5" (the format the server parses),
// but older records may hold just "5". Label it once, never "Semester Semester 5".
export function semesterLabel(value) {
  if (value == null || value === '') return '';
  const text = String(value).trim();
  return /^semester\b/i.test(text) ? text : `Semester ${text}`;
}

// The academic year starts in Winter: regular students are in odd semesters in Winter terms and even
// semesters in Spring terms. Summer terms (retakes) have no standard study groups. Mirrors
// server/src/utils/studyGroups.js.
const CYCLE = { Winter: [1, 3, 5, 7, 9], Spring: [2, 4, 6, 8, 10], Summer: [] };
export const ALL_SEMESTERS = Array.from({ length: 10 }, (_, index) => index + 1);
export const termSemesters = (season) => CYCLE[season] ?? [];
export const isOnCycle = (season, semester) => termSemesters(season).includes(Number(semester));
export const seasonOf = (term) => term?.season ?? String(term?.name ?? '').split(' ')[0];
// The season a semester normally falls in (odd → Winter, even → Spring).
export const semesterSeason = (semester) => (Number(semester) % 2 ? 'Winter' : 'Spring');
export const semesterNumber = (value) => Number(String(value ?? '').match(/\d+/)?.[0]);

export function cycleNote(season) {
  if (season === 'Summer') return 'Summer terms have no standard study groups.';
  return `${season} terms run the ${season === 'Winter' ? 'odd' : 'even'} semesters (${termSemesters(season).join(', ')}).`;
}
