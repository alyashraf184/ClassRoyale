// Restores a deleted course offering from a seed backup, keeping its original _id. Refuses if the
// offering (or another offering of the same course in that term) already exists.
//
//   node src/scripts/restoreOffering.js <offeringId> [backupFolder]           dry run
//   node src/scripts/restoreOffering.js <offeringId> [backupFolder] --apply   writes it
//
// backupFolder defaults to the newest folder in server/seed-backups. Past-term offerings come back
// with assigned counts of 0, as the seed leaves every past term.
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';

const APPLY = process.argv.includes('--apply');
const [offeringId, backupArg] = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const objectId = (value) => new mongoose.Types.ObjectId(String(value?.$oid ?? value));
const date = (value) => (value ? new Date(value.$date ?? value) : value);

async function main() {
  if (!mongoose.isValidObjectId(offeringId)) throw new Error('Usage: node src/scripts/restoreOffering.js <offeringId> [backupFolder] [--apply]');
  const backups = path.join(SERVER_ROOT, 'seed-backups');
  const folder = backupArg ? path.resolve(backupArg) : path.join(backups, fs.readdirSync(backups).sort().at(-1));
  const saved = JSON.parse(fs.readFileSync(path.join(folder, 'courseofferings.json'), 'utf8'))
    .find((offering) => String(offering._id?.$oid ?? offering._id) === offeringId);
  if (!saved) throw new Error(`Offering ${offeringId} is not in ${folder}.`);

  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection.db;
  console.log(`Database: ${db.databaseName}. Mode: ${APPLY ? 'APPLY' : 'dry run (pass --apply to write)'}. Backup: ${path.basename(folder)}.`);

  const [course, term] = await Promise.all([
    db.collection('courses').findOne({ _id: objectId(saved.course) }),
    db.collection('terms').findOne({ _id: objectId(saved.term) }),
  ]);
  if (!course || !term) throw new Error('Its course or term no longer exists, so it cannot be restored as it was.');
  if (await db.collection('courseofferings').findOne({ _id: objectId(saved._id) })) throw new Error('That offering already exists.');
  if (await db.collection('courseofferings').findOne({ course: course._id, term: term._id })) {
    throw new Error(`${course.code} already has another offering in ${term.name}.`);
  }

  const isPast = new Date(term.termEnd) < new Date();
  const offering = {
    ...saved,
    _id: objectId(saved._id),
    course: course._id,
    term: term._id,
    createdAt: date(saved.createdAt),
    updatedAt: new Date(),
    groups: saved.groups.map((group) => ({
      ...group,
      ...(group._id ? { _id: objectId(group._id) } : {}),
      assignedCount: isPast ? 0 : group.assignedCount ?? 0,
    })),
  };
  console.log(`${course.code} – ${course.name} in ${term.name}: ${offering.groups.length} groups, ${offering.isPublished ? 'published' : 'unpublished'}.`);
  if (APPLY) {
    await db.collection('courseofferings').insertOne(offering);
    console.log('Restored.');
  } else {
    console.log('Nothing written.');
  }
}

main()
  .catch((error) => { console.error(error.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
