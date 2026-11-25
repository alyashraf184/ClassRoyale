import mongoose from 'mongoose';
import { oid } from './util.js';

// Terms recreated with the IDs that orphaned documents still reference, so their offerings,
// templates and history become valid again.
const KNOWN_IDS = {
  'Winter 2025': '6ac6566fe9d8dcc3f677b547',
  'Spring 2026': '6acb62e95528cf71477957b0',
  'Winter 2026': '6af5d5ae2159bff9e554fef0',
};
// Deleted terms whose only documents are discarded or re-pointed by the seed.
export const DISCARDED_TERM_IDS = ['6ad34692c73f3a2ed47aaf0f'];
export const REPOINTED_TERM_IDS = ['6af1eef0b5cc03b9b286b811', '6af1eef0b5cc03b9b286b812'];

function standardDates(season, year) {
  if (season === 'Winter') {
    return { termStart: `${year}-09-20`, termEnd: `${year + 1}-01-25`, teachingStart: `${year}-09-20`,
      teachingEnd: `${year + 1}-01-08`, advisingDeadline: `${year}-09-27`, swapDeadline: `${year}-09-20` };
  }
  if (season === 'Spring') {
    return { termStart: `${year}-02-07`, termEnd: `${year}-06-20`, teachingStart: `${year}-02-07`,
      teachingEnd: `${year}-05-28`, advisingDeadline: `${year}-02-14`, swapDeadline: `${year}-02-07` };
  }
  return { termStart: `${year}-07-05`, termEnd: `${year}-08-28`, teachingStart: `${year}-07-05`,
    teachingEnd: `${year}-08-20`, advisingDeadline: `${year}-07-08`, swapDeadline: `${year}-07-05` };
}

const PAST = [
  ['Winter', 2022], ['Spring', 2023], ['Summer', 2023], ['Winter', 2023], ['Spring', 2024], ['Summer', 2024],
  ['Winter', 2024], ['Spring', 2025], ['Summer', 2025], ['Winter', 2025], ['Spring', 2026], ['Summer', 2026],
];

// Winter 2026 is the scheduling term. It starts after today (2026-11-17) because whole-schedule
// swaps are only possible before a term starts; advising stays open until 12 December.
const SCHEDULING = { season: 'Winter', year: 2026, termStart: '2026-12-05', termEnd: '2027-04-10',
  teachingStart: '2026-12-05', teachingEnd: '2027-03-25', advisingDeadline: '2026-12-12', swapDeadline: '2026-12-05' };
// Empty future term used as the target when duplicating offerings (requirement 24).
const NEXT = { season: 'Spring', year: 2027, termStart: '2027-04-24', termEnd: '2027-08-07',
  teachingStart: '2027-04-24', teachingEnd: '2027-07-24', advisingDeadline: '2027-05-01', swapDeadline: '2027-04-24' };

export const SCHEDULING_TERM = 'Winter 2026';

// Study groups per major and semester. Winter runs the odd semesters and Spring the even ones;
// Summer has none until the administrator adds them. Saved on every term of that season.
export const STUDY_GROUPS = {
  Winter: { CSEN: { 1: 3, 3: 3, 5: 3, 7: 2, 9: 2 }, DMET: { 1: 2, 3: 2, 5: 2, 7: 2, 9: 1 } },
  Spring: { CSEN: { 2: 3, 4: 3, 6: 3, 8: 2, 10: 2 }, DMET: { 2: 2, 4: 2, 6: 2, 8: 2, 10: 1 } },
  Summer: { CSEN: {}, DMET: {} },
};
const studyGroupsFor = (season) => Object.entries(STUDY_GROUPS[season]).flatMap(([major, counts]) =>
  Object.entries(counts).map(([semester, count]) => ({ major, semester: Number(semester), count })));

export const TERMS = [
  ...PAST.map(([season, year]) => ({ season, year, ...standardDates(season, year) })),
  SCHEDULING,
  NEXT,
].map((term) => {
  const name = `${term.season} ${term.year}`;
  return { ...term, name, studyGroups: studyGroupsFor(term.season), _id: KNOWN_IDS[name] ? new mongoose.Types.ObjectId(KNOWN_IDS[name]) : oid(`term:${name}`) };
});

// Past terms in which a student in `semester` (in Winter 2026) took each earlier semester:
// semester s-1 in Spring 2026, s-2 in Winter 2025, and so on back to semester 1.
export function termForSemester(currentSemester, semester) {
  const back = currentSemester - semester; // 1 = the previous regular term
  const regular = TERMS.filter((term) => term.season !== 'Summer' && term.name !== SCHEDULING_TERM && term.year <= 2026
    && !(term.season === 'Spring' && term.year === 2027));
  return regular[regular.length - back] ?? null;
}

// The Summer term that follows a regular term (retakes happen there).
export function summerAfter(term) {
  const year = term.season === 'Winter' ? term.year + 1 : term.year;
  return TERMS.find((candidate) => candidate.season === 'Summer' && candidate.year === year) ?? null;
}

export const termByName = (name) => TERMS.find((term) => term.name === name);
