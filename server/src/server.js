import './config/loadEnvironment.js';
import { connectDatabase } from './config/database.js';
import mongoose from 'mongoose';

const port = Number(process.env.PORT) || 5000;

async function startServer() {
  await connectDatabase(process.env.MONGODB_URI);
  console.log('Connected to MongoDB');

  const { default: app } = await import('./app.js');
  app.listen(port, () => {
    console.log(`API listening on http://localhost:${port}`);
  });
}

startServer().catch(async (error) => {
  console.error('API startup failed:', error.message);
  await mongoose.disconnect();
  process.exitCode = 1;
});
