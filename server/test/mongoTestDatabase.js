import '../src/config/loadEnvironment.js';
import { connectDatabase } from '../src/config/database.js';
import mongoose from 'mongoose';

const testDatabasePattern = /^bt_[a-f0-9]{32}$/;

export async function connectToTestDatabase(databaseName) {
  if (!testDatabasePattern.test(databaseName)) {
    throw new Error('Test database name is not a valid isolated ClassRoyale test database.');
  }

  const configuredUri = process.env.MONGODB_URI;
  if (!configuredUri) {
    throw new Error('MONGODB_URI must be configured in server/.env to run database tests.');
  }

  let testUri;
  try {
    const uri = new URL(configuredUri);
    if (!['mongodb:', 'mongodb+srv:'].includes(uri.protocol)) {
      throw new Error();
    }

    const configuredDatabaseName = decodeURIComponent(uri.pathname.replace(/^\/+/, ''));
    if (configuredDatabaseName === databaseName) {
      throw new Error();
    }

    uri.pathname = `/${databaseName}`;
    testUri = uri.toString();
  } catch {
    throw new Error('MONGODB_URI must be a valid MongoDB URI with a separate application database name.');
  }

  await connectDatabase(testUri);
}

export async function dropTestDatabase(databaseName) {
  try {
    if (mongoose.connection.readyState === 1) {
      if (mongoose.connection.name !== databaseName || !testDatabasePattern.test(databaseName)) {
        throw new Error("Refusing to drop a database that is not this test run's isolated database.");
      }
      await mongoose.connection.dropDatabase();
    }
  } finally {
    await mongoose.disconnect();
  }
}
