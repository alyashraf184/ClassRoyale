import './config/loadEnvironment.js';
import { connectDatabase } from './config/database.js';
import mongoose from 'mongoose';
import { scanProbationWarnings } from './services/probationWarningService.js';
import { scanAdvisingDeadlineReminders } from './services/advisingDeadlineReminderService.js';
import { startSwapMatchAlertWorker } from './services/swapMatchAlertService.js';

const port = Number(process.env.PORT) || 5000;
const configuredProbationScanInterval = Number(process.env.PROBATION_SCAN_INTERVAL_MS);
const PROBATION_SCAN_INTERVAL = Number.isFinite(configuredProbationScanInterval)
  && configuredProbationScanInterval >= 60_000
  ? configuredProbationScanInterval
  : 60 * 60 * 1000;

async function runProbationWarningScan(trigger) {
  try {
    const { scanned, sent } = await scanProbationWarnings();
    console.log(`Probation warning ${trigger} scan complete: ${scanned} advising student(s) scanned, ${sent} warning(s) sent.`);
  } catch (error) {
    console.error(`Probation warning ${trigger} scan failed:`, error.message);
  }
}

async function runAdvisingDeadlineReminderScan(trigger) {
  try {
    const { scanned, sent } = await scanAdvisingDeadlineReminders();
    console.log(`Advising deadline ${trigger} scan complete: ${scanned} open schedule(s) scanned, ${sent} reminder(s) sent.`);
  } catch (error) {
    console.error(`Advising deadline ${trigger} scan failed:`, error.message);
  }
}

async function startServer() {
  console.log('Attempting to connect to MongoDB with URI:', process.env.MONGODB_URI?.replace(/:([^@]*)@/, ':****@'));
  await connectDatabase(process.env.MONGODB_URI);
  console.log('Connected to MongoDB');

  const { default: app } = await import('./app.js');
  const server = app.listen(port, () => {
    console.log(`API listening on http://localhost:${port}`);
    console.log(`Probation warning scheduler enabled: startup plus every ${PROBATION_SCAN_INTERVAL} ms.`);
    void runProbationWarningScan('startup');
    void runAdvisingDeadlineReminderScan('startup');
    const scanTimer = setInterval(() => void runProbationWarningScan('scheduled'), PROBATION_SCAN_INTERVAL);
    scanTimer.unref();
    const reminderTimer = setInterval(() => void runAdvisingDeadlineReminderScan('scheduled'), PROBATION_SCAN_INTERVAL);
    reminderTimer.unref();
    const stopSwapMatchAlerts = startSwapMatchAlertWorker();
    server.once('close', stopSwapMatchAlerts);
    process.once('SIGINT', () => { stopSwapMatchAlerts(); process.exit(0); });
    process.once('SIGTERM', () => { stopSwapMatchAlerts(); process.exit(0); });
  });
}

startServer().catch(async (error) => {
  console.error('API startup failed:', error.message);
  await mongoose.disconnect();
  process.exitCode = 1;
});

