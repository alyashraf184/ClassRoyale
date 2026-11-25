// One-time: give every academic term its study groups (requirements 28-30) so they match the
// standard schedule templates that already exist. Only the terms' studyGroups field is written;
// offerings, templates, students, schedules and requests are not touched.
//
//   node src/scripts/backfillStudyGroups.js           dry run: prints what each term would get
//   node src/scripts/backfillStudyGroups.js --apply   writes it
//
// A term keeps any study groups it already has. A term with none starts from the usual GUC counts
// for its season (Winter: odd semesters, Spring: even, Summer: none). Either way the counts are
// raised to cover the highest group any of the term's templates uses.
import 'dotenv/config';
import mongoose from 'mongoose';
import { STUDY_GROUPS } from './testData/terms.js';
import { studyGroupsCoveringTemplates } from '../utils/studyGroups.js';

const APPLY = process.argv.includes('--apply');

const seasonDefaults = (season) => Object.entries(STUDY_GROUPS[season] ?? {}).flatMap(([major, counts]) =>
  Object.entries(counts).map(([semester, count]) => ({ major, semester: Number(semester), count })));
const describe = (studyGroups) => studyGroups.map((entry) => `${entry.major} ${entry.semester}:${entry.count}`).join('  ') || '(none)';

async function main() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not set.');
  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection.db;
  console.log(`Database: ${db.databaseName}. Mode: ${APPLY ? 'APPLY' : 'dry run (pass --apply to write)'}.`);

  const templates = await db.collection('standard_schedule_templates')
    .find().project({ term: 1, major: 1, semester: 1, studyGroup: 1 }).toArray();
  const terms = await db.collection('terms').find().sort({ termStart: 1 }).toArray();
  for (const term of terms) {
    const base = term.studyGroups?.length ? term.studyGroups : seasonDefaults(term.season);
    const own = templates.filter((template) => String(template.term) === String(term._id));
    const studyGroups = studyGroupsCoveringTemplates(base, own);
    console.log(`${term.name.padEnd(12)} ${String(own.length).padStart(2)} templates  →  ${describe(studyGroups)}`);
    if (APPLY) await db.collection('terms').updateOne({ _id: term._id }, { $set: { studyGroups } });
  }
  console.log(APPLY ? `Updated ${terms.length} terms.` : 'Nothing written.');
}

main()
  .catch((error) => { console.error(error.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
