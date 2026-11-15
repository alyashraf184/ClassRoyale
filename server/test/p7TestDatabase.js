import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';

// Person 7 test database setup. P7 tests must never touch the team's shared database:
//   - server/.env and MONGODB_URI are never read here;
//   - by default each run starts its own in-memory MongoDB replica set
//     (mongodb-memory-server), so transactions work and nothing outlives the run;
//   - P7_TEST_MONGODB_URI may point at a dedicated test server instead;
//   - every database name ends in `_test`, and nothing is written or dropped unless it does.

const SAFE_NAME = /^p7_[a-f0-9]{32}_test$/;

let replSet = null;

export class UnsafeTestDatabaseError extends Error {}

function assertSafeName(name) {
  if (typeof name !== 'string' || !name.endsWith('_test') || !SAFE_NAME.test(name)) {
    throw new UnsafeTestDatabaseError(`Refusing to use database "${name}": P7 tests only run on databases named p7_<id>_test.`);
  }
}

function hostOf(uri) {
  try { return new URL(uri.replace(/^mongodb\+srv:/, 'https:').replace(/^mongodb:/, 'https:')).host.toLowerCase(); } catch { return null; }
}

// A fresh, uniquely named database for one test run.
export function newP7TestDatabaseName() {
  const name = `p7_${randomUUID().replaceAll('-', '')}_test`;
  assertSafeName(name);
  return name;
}

export async function connectP7TestDatabase(name) {
  assertSafeName(name);
  const external = process.env.P7_TEST_MONGODB_URI;

  if (external) {
    // A dedicated test server: never the same host as the application's database.
    const appHost = process.env.MONGODB_URI ? hostOf(process.env.MONGODB_URI) : null;
    const testHost = hostOf(external);
    if (!testHost) throw new UnsafeTestDatabaseError('P7_TEST_MONGODB_URI is not a valid MongoDB URI.');
    if (appHost && appHost === testHost) {
      throw new UnsafeTestDatabaseError('P7_TEST_MONGODB_URI points at the same server as MONGODB_URI; use a dedicated test server.');
    }
    await mongoose.connect(external, { dbName: name, serverSelectionTimeoutMS: 10000 });
  } else {
    const { MongoMemoryReplSet } = await import('mongodb-memory-server');
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    await mongoose.connect(replSet.getUri(), { dbName: name });
  }

  // Checked again after connecting, before any test writes.
  assertSafeName(mongoose.connection.name);
  if (mongoose.connection.name !== name) throw new UnsafeTestDatabaseError('Connected to an unexpected database.');
}

export async function dropP7TestDatabase(name) {
  try {
    if (mongoose.connection.readyState === 1) {
      assertSafeName(name);
      assertSafeName(mongoose.connection.name);
      if (mongoose.connection.name !== name) throw new UnsafeTestDatabaseError("Refusing to drop a database that is not this test run's database.");
      await mongoose.connection.dropDatabase();
    }
  } finally {
    await mongoose.disconnect();
    if (replSet) {
      await replSet.stop();
      replSet = null;
    }
  }
}
