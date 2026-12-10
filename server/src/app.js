
import cors from 'cors';
import express from 'express';
import MongoStore from 'connect-mongo';
import session from 'express-session';
import mongoose from 'mongoose';

import authRoutes from './routes/authRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import academicStandingRoutes from './routes/academicStandingRoutes.js';
import profileRoutes from './routes/profileRoutes.js';
import courseRoutes from './routes/courseRoutes.js';
import termRoutes from './routes/termRoutes.js';
import studentDirectoryRoutes from './routes/studentDirectoryRoutes.js';
import workflowDashboardRoutes from './routes/workflowDashboardRoutes.js';
import calendarRoutes from './routes/calendarRoutes.js';
import courseOfferingRoutes from './routes/courseOfferingRoutes.js';
import standardScheduleRoutes from './routes/standardScheduleRoutes.js';
import studentScheduleRoutes from './routes/studentScheduleRoutes.js';
import advisorRoutes from './routes/advisorRoutes.js';
import advisingStudentRoutes from './routes/advisingStudentRoutes.js';
import academicHistoryRoutes from './routes/academicHistoryRoutes.js';
import schedulingPreferenceRoutes from './routes/schedulingPreferenceRoutes.js';
import mandatoryCandidateRoutes from './routes/mandatoryCandidateRoutes.js';
import eligibleOtherCourseRoutes from './routes/eligibleOtherCourseRoutes.js';
import mandatoryCourseRemovalRequestRoutes from './routes/mandatoryCourseRemovalRequestRoutes.js';
import exitExamRequestRoutes from './routes/exitExamRequestRoutes.js';
import graduationPlanRoutes from './routes/graduationPlanRoutes.js';
import walletRoutes from './routes/walletRoutes.js';
import swapDestinationRoutes from './routes/swapDestinationRoutes.js';
import swapRequestRoutes from './routes/swapRequestRoutes.js';
import swapMatchAlertRoutes from './routes/swapMatchAlertRoutes.js';
import deadlineRescueRoutes from './routes/deadlineRescueRoutes.js';
import advisorPriorityRoutes from './routes/advisorPriorityRoutes.js';
import semesterSandboxRoutes from './routes/semesterSandboxRoutes.js';
import slotChangeRoutes from './routes/slotChangeRoutes.js';

// Latest team additions
import financialRecordRoutes from './routes/financialRecordRoutes.js';
import activityHistorySearchRoutes from './routes/activityHistorySearchRoutes.js';
import extraHoursRoutes from './routes/extraHoursRoutes.js';

// Requirement 123
import scheduleActivityHistoryRoutes from './routes/scheduleActivityHistoryRoutes.js';
import { sendError } from './utils/userFacingError.js';

const app = express();

if (!process.env.MONGODB_URI) {
  throw new Error('MONGODB_URI must be set before starting the API.');
}

if (!process.env.SESSION_SECRET) {
  throw new Error('SESSION_SECRET must be set before starting the API.');
}

app.use(cors({
  origin: process.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
  credentials: true,
}));

app.use(express.json());

app.use(session({
  name: 'classroyale.sid',
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  store: MongoStore.create({
    client: mongoose.connection.getClient(),
    collectionName: 'sessions',
  }),
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 8 * 60 * 60 * 1000,
  },
}));

app.get('/api/health', (_request, response) => {
  response.json({
    status: 'ok',
    database: 'configured',
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/academic-standing', academicStandingRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/terms', termRoutes);
app.use('/api/courses', courseRoutes);
app.use('/api/students', studentDirectoryRoutes);
app.use('/api/workflow-dashboard', workflowDashboardRoutes);
app.use('/api/calendar', calendarRoutes);
app.use('/api/course-offerings', courseOfferingRoutes);
app.use('/api/standard-schedules', standardScheduleRoutes);
app.use('/api/student-schedule', studentScheduleRoutes);
app.use('/api/student-schedule/me/swap-destinations', swapDestinationRoutes);
app.use('/api/swap-requests', swapRequestRoutes);
app.use('/api/swap-match-alerts', swapMatchAlertRoutes);
app.use('/api/deadline-rescue', deadlineRescueRoutes);
app.use('/api/advisor-priority', advisorPriorityRoutes);
app.use('/api/semester-sandbox', semesterSandboxRoutes);
app.use('/api/slot-change-requests', slotChangeRoutes);
app.use('/api/advisors', advisorRoutes);
app.use('/api/advising-students', advisingStudentRoutes);
app.use('/api/academic-history', academicHistoryRoutes);
app.use('/api/scheduling-preferences', schedulingPreferenceRoutes);
app.use('/api/mandatory-candidates', mandatoryCandidateRoutes);
app.use('/api/eligible-other-courses', eligibleOtherCourseRoutes);
app.use('/api/mandatory-course-removal-requests', mandatoryCourseRemovalRequestRoutes);
app.use('/api/exit-exam-requests', exitExamRequestRoutes);
app.use('/api/graduation-plans', graduationPlanRoutes);
app.use('/api/wallet', walletRoutes);

// Requirement 123
app.use('/api/schedule-activity-history', scheduleActivityHistoryRoutes);

// Latest team additions
app.use('/api/extra-hours-financial-records', financialRecordRoutes);
app.use('/api/activity-history-search', activityHistorySearchRoutes);
app.use('/api/extra-hours', extraHoursRoutes);

// Unknown API addresses answer in JSON, like every other API error.
app.use('/api', (request, response) => {
  response.status(404).json({ error: `There is no API endpoint for ${request.method} ${request.originalUrl}.` });
});

// Last resort for errors a route didn't handle itself (Express 5 forwards rejected async handlers
// here): always JSON with a readable message, never Express's HTML error page or a stack trace.
app.use((error, request, response, next) => {
  if (response.headersSent) return next(error);
  if (error.type === 'entity.parse.failed') return response.status(400).json({ error: 'The request body isn’t valid JSON.' });
  if (error.type === 'entity.too.large') return response.status(413).json({ error: 'The request is too large for the server to accept.' });
  return sendError(response, error, `handling ${request.method} ${request.originalUrl}`, error.status ?? 500);
});

export default app;
