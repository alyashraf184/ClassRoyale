import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';

// Deterministic ObjectId for a seeded document, so re-running the seed updates the same
// documents instead of creating new ones.
export function oid(key) {
  return new mongoose.Types.ObjectId(createHash('md5').update(`seed:${key}`).digest('hex').slice(0, 24));
}

export const id = (value) => String(value?._id ?? value);

// Small seeded PRNG (mulberry32) so generated grades are stable between runs.
export function rngFor(key) {
  let seed = parseInt(createHash('md5').update(key).digest('hex').slice(0, 8), 16);
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const day = (iso) => new Date(`${iso}T00:00:00.000Z`);
export const daysAgo = (now, days, hour = 10) => {
  const date = new Date(now.getTime() - days * 86400000);
  date.setUTCHours(hour, 0, 0, 0);
  return date;
};

// Validates `data` against the Mongoose model (including pre('validate') hooks), then writes it
// with the raw driver so explicit createdAt/updatedAt values are kept and save hooks that
// would clear review fingerprints do not run. Replaces any existing document with the same _id.
export async function putDocument(Model, data, { now = new Date() } = {}) {
  const doc = new Model(data);
  await doc.validate();
  const plain = doc.toObject({ depopulate: true, virtuals: false });
  if (Model.schema.options.timestamps) {
    plain.createdAt = data.createdAt ?? now;
    plain.updatedAt = data.updatedAt ?? plain.createdAt;
  }
  await Model.collection.replaceOne({ _id: plain._id }, plain, { upsert: true });
  return plain;
}

export async function backupCollections(db, directory) {
  await mkdir(directory, { recursive: true });
  const collections = await db.listCollections().toArray();
  for (const { name } of collections) {
    if (name.startsWith('system.')) continue;
    const documents = await db.collection(name).find().toArray();
    await writeFile(path.join(directory, `${name}.json`), JSON.stringify(documents, null, 1));
  }
  return collections.length;
}

export function assert(condition, message) {
  if (!condition) throw new Error(`Seed verification failed: ${message}`);
}
