import { setServers } from 'node:dns/promises';
import mongoose from 'mongoose';

export async function connectDatabase(uri) {
  const dnsServers = process.env.DNS_SERVERS?.split(',').map((server) => server.trim()).filter(Boolean);
  if (dnsServers?.length) {
    setServers(dnsServers);
  }

  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
    authSource: 'admin'
  });
}
