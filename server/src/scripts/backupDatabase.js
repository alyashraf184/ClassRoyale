// Full backup of the app's database: every collection's documents and indexes, written as
// canonical Extended JSON so ObjectIds, dates and numbers come back exactly (unlike plain JSON).
//
//   node src/scripts/backupDatabase.js            backs up the database in MONGODB_URI
//
// Output: server/db-backups/<database>-<timestamp>/ with one <collection>.json per collection,
// <collection>.indexes.json, and manifest.json (counts per collection). Restore with
// restoreDatabase.js. The folder is git-ignored because it contains password hashes.
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';

const { EJSON } = mongoose.mongo.BSON;
const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

async function main() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not set.');
  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection.db;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const folder = path.join(SERVER_ROOT, 'db-backups', `${db.databaseName}-${stamp}`);
  fs.mkdirSync(folder, { recursive: true });

  const manifest = { database: db.databaseName, createdAt: new Date().toISOString(), collections: {} };
  const collections = (await db.listCollections({}, { nameOnly: true }).toArray())
    .map((item) => item.name).filter((name) => !name.startsWith('system.')).sort();
  for (const name of collections) {
    const documents = await db.collection(name).find({}).toArray();
    const indexes = await db.collection(name).indexes();
    fs.writeFileSync(path.join(folder, `${name}.json`), EJSON.stringify(documents, null, 1, { relaxed: false }));
    fs.writeFileSync(path.join(folder, `${name}.indexes.json`), JSON.stringify(indexes, null, 1));
    manifest.collections[name] = documents.length;
  }
  fs.writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify(manifest, null, 2));
  const total = Object.values(manifest.collections).reduce((sum, count) => sum + count, 0);
  console.log(`Backed up ${collections.length} collections (${total} documents) from ${db.databaseName} to ${folder}`);
}

main()
  .catch((error) => { console.error(error.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
