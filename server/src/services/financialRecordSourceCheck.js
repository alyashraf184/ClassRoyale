import mongoose from 'mongoose';
import { FINANCIAL_RECORD_REQUEST_SOURCE, FINANCIAL_RECORD_SOURCES } from './financialRecordSources.js';

// Person 7: checks that the Person 6 collections a financial-records call reads actually
// exist, so a missing or renamed source shows up as meta.sourcesMissing instead of looking
// like "no records". The collection list is cached for SOURCE_CHECK_TTL_MS, not read on
// every request, and each missing name is logged once per process.

export const SOURCE_CHECK_TTL_MS = 60_000;

// List, export and details all read Person 6's extra-hours requests.
export const LIST_SOURCE_COLLECTIONS = [...new Set(FINANCIAL_RECORD_SOURCES.map((source) => source.collection))];
export const DETAIL_SOURCE_COLLECTIONS = [...new Set([...LIST_SOURCE_COLLECTIONS, FINANCIAL_RECORD_REQUEST_SOURCE.collection])];

let cache = null; // { names: Set<string>, checkedAt: number }
const warned = new Set();

async function existingCollectionNames(now) {
  if (cache && now - cache.checkedAt < SOURCE_CHECK_TTL_MS) return cache.names;
  const wanted = DETAIL_SOURCE_COLLECTIONS;
  const found = await mongoose.connection.db
    .listCollections({ name: { $in: wanted } }, { nameOnly: true })
    .toArray();
  cache = { names: new Set(found.map((collection) => collection.name)), checkedAt: now };
  return cache.names;
}

// Returns the names in `expected` that do not exist. If the check itself fails (for example
// a database user without listCollections permission), it reports nothing missing and the
// call carries on as before, so the check can never turn a request into a 500.
export async function findMissingFinancialRecordSources(expected, { now = Date.now() } = {}) {
  let names;
  try {
    names = await existingCollectionNames(now);
  } catch (error) {
    console.warn('Unable to check extra-hours source collections:', error.message);
    return [];
  }
  const missing = expected.filter((name) => !names.has(name));
  for (const name of missing) {
    if (warned.has(name)) continue;
    warned.add(name);
    console.warn(`Extra-hours financial records: source collection "${name}" was not found. Check docs/p7/P6_CONTRACT.md and P6_COLLECTIONS in financialRecordSources.js.`);
  }
  return missing;
}

// Tests only: forget the cached collection list and the warnings already logged.
export function resetFinancialRecordSourceCheck() {
  cache = null;
  warned.clear();
}
