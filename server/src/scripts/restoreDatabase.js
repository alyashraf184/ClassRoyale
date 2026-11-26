// Restores a backup made by backupDatabase.js. Every backed-up collection is replaced with the
// backup's documents and indexes; collections that aren't in the backup are left alone.
//
//   node src/scripts/restoreDatabase.js <backupFolder>                      dry run: shows what changes
//   node src/scripts/restoreDatabase.js <backupFolder> --apply --into=<db>  restores into that database
//
// --into must name the target database explicitly (the one in MONGODB_URI's cluster), so a backup
// is never written over the wrong database by accident.
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';

const { EJSON } = mongoose.mongo.BSON;
const APPLY = process.argv.includes('--apply');
const into = process.argv.find((arg) => arg.startsWith('--into='))?.slice('--into='.length);
const folder = process.argv.slice(2).find((arg) => !arg.startsWith('--'));

async function main() {
  if (!folder || !fs.existsSync(path.join(folder, 'manifest.json'))) {
    throw new Error('Usage: node src/scripts/restoreDatabase.js <backupFolder> [--apply --into=<database>]');
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8'));
  if (APPLY && !into) throw new Error('Pass --into=<database> with --apply to name the database to overwrite.');

  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection.client.db(into ?? mongoose.connection.db.databaseName);
  console.log(`Backup of ${manifest.database} from ${manifest.createdAt} → ${db.databaseName}. Mode: ${APPLY ? 'APPLY' : 'dry run'}.`);

  for (const [name, count] of Object.entries(manifest.collections)) {
    const documents = EJSON.parse(fs.readFileSync(path.join(folder, `${name}.json`), 'utf8'), { relaxed: false });
    if (documents.length !== count) throw new Error(`${name}.json has ${documents.length} documents, but the manifest says ${count}.`);
    const current = await db.collection(name).estimatedDocumentCount().catch(() => 0);
    console.log(`${name.padEnd(40)} ${String(current).padStart(6)} now → ${count} from backup`);
    if (!APPLY) continue;
    await db.collection(name).deleteMany({});
    if (documents.length) await db.collection(name).insertMany(documents, { ordered: false });
    const indexes = JSON.parse(fs.readFileSync(path.join(folder, `${name}.indexes.json`), 'utf8'))
      .filter((index) => index.name !== '_id_');
    for (const { key, name: indexName, v: _version, ns: _namespace, ...options } of indexes) {
      await db.collection(name).createIndex(key, { name: indexName, ...options }).catch((error) => {
        if (!/already exists|same name/i.test(error.message)) throw error;
      });
    }
  }
  console.log(APPLY ? 'Restore complete.' : 'Nothing written. Add --apply --into=<database> to restore.');
}

main()
  .catch((error) => { console.error(error.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
