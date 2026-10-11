import { Router } from 'express';
import User from '../models/User.js';
import mongoose from 'mongoose';
import AdvisorMembership from '../models/AdvisorMembership.js';
import AdvisingRequest, { ADVISING_REQUEST_TYPES } from '../models/AdvisingRequest.js';
import { ADVISING_REASONS } from '../models/advisingReasons.js';
import '../models/Term.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { getWorkflowStateMap } from '../services/workflowStatus.js';
import { blockingStepsForRole, ADVISING_STUDENT_WORKFLOW_STATUSES } from '../utils/workflowStatus.js';
import { STUDENT_MAJORS } from '../utils/majors.js';

const router = Router();
router.use(requireAuth, requireRole('advisor'));

router.get('/filter-options', async (request, response) => {
  const studentQuery = { role: 'advising_student' };
  const [assignedIds, memberships] = await Promise.all([
    User.distinct('studentProfile.assignedAdvisor', studentQuery),
    AdvisorMembership.find({ status: 'active' }).select('advisor').lean(),
  ]);
  const ids = [...new Set([...assignedIds, ...memberships.map((entry) => entry.advisor)].filter(Boolean).map(String))];
  const advisors = await User.find({ _id: { $in: ids }, role: 'advisor', isActive: true }).select('fullName email').sort({ fullName: 1, _id: 1 }).lean();
  const labels = (values) => Object.entries(values).map(([value, label]) => ({ value, label }));
  response.json({
    currentAdvisorId: request.authenticatedUserId,
    advisors: advisors.map((advisor) => ({ id: advisor._id, fullName: advisor.fullName, email: advisor.email })),
    majors: STUDENT_MAJORS,
    semesters: Array.from({ length: 10 }, (_, index) => `Semester ${index + 1}`),
    academicStandings: await User.distinct('studentProfile.academicStanding', studentQuery),
    blockingSteps: blockingStepsForRole('advising_student'),
    workflowStatuses: ADVISING_STUDENT_WORKFLOW_STATUSES,
    accountStatuses: [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }],
    advisingReasons: labels(ADVISING_REASONS), pendingRequestTypes: labels(ADVISING_REQUEST_TYPES),
  });
});

// Requirement 50 permits any active advising-system Advisor to browse ALL
// advising students. Assignment constrains some later actions, not this list.
router.get('/', async (request, response) => {
  const { search } = request.query;
  if (search !== undefined && (typeof search !== 'string' || search.length > 200)) {
    return response.status(400).json({ error: 'Enter a search term of at most 200 characters.' });
  }
  const query = { role: 'advising_student' };
  for (const key of ['advisor', 'major', 'semester', 'academicStanding', 'advisingReason', 'workflowStatus', 'blockingStep', 'accountStatus', 'pendingRequestType']) {
    const value = request.query[key];
    if (value !== undefined && (typeof value !== 'string' || value.length > 200)) {
      return response.status(400).json({ error: `Invalid ${key} filter.` });
    }
  }
  const filter = (key) => request.query[key]?.trim();
  const advisor = filter('advisor');
  if (advisor) {
    if (advisor === 'unassigned') query['studentProfile.assignedAdvisor'] = null;
    else if (advisor === 'me') query['studentProfile.assignedAdvisor'] = request.authenticatedUserId;
    else if (mongoose.isValidObjectId(advisor)) query['studentProfile.assignedAdvisor'] = new mongoose.Types.ObjectId(advisor);
    else return response.status(400).json({ error: 'Select a valid Advisor filter.' });
  }
  if (filter('major')) query['studentProfile.major'] = filter('major');
  if (filter('semester')) query['studentProfile.currentSemester'] = filter('semester');
  if (filter('academicStanding')) query['studentProfile.academicStanding'] = filter('academicStanding');
  if (filter('accountStatus') === 'active') query.isActive = true;
  if (filter('accountStatus') === 'inactive') query.isActive = false;
  const requestedWorkflowStatus = filter('workflowStatus');
  if (requestedWorkflowStatus && !ADVISING_STUDENT_WORKFLOW_STATUSES.includes(requestedWorkflowStatus)) {
    return response.status(400).json({ error: 'Select a valid workflow status.' });
  }
  if (filter('advisingReason')) {
    if (!Object.hasOwn(ADVISING_REASONS, filter('advisingReason'))) return response.status(400).json({ error: 'Select a valid advising reason.' });
    query['studentProfile.advisingReasons'] = filter('advisingReason');
  }
  if (filter('pendingRequestType')) {
    if (!Object.hasOwn(ADVISING_REQUEST_TYPES, filter('pendingRequestType'))) return response.status(400).json({ error: 'Select a valid pending-request type.' });
    query._id = { $in: await AdvisingRequest.distinct('student', { status: 'pending', type: filter('pendingRequestType') }) };
  }
  if (search?.trim()) {
    // Treat user input as literal text, never as a regex or MongoDB query.
    const pattern = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    query.$or = [
      { 'studentProfile.studentId': pattern },
      { fullName: pattern },
      { email: pattern },
    ];
  }
  const students = await User.find(query)
    .select('fullName email role isActive studentProfile.studentId studentProfile.studentType studentProfile.major studentProfile.currentSemester studentProfile.academicStanding studentProfile.assignedAdvisor studentProfile.scheduleStatus studentProfile.blockingStep updatedAt')
    .populate({ path: 'studentProfile.assignedAdvisor', select: 'fullName email isActive' })
    .sort({ fullName: 1, _id: 1 }).lean();
  const workflowStates = await getWorkflowStateMap(students);

  const result = students.map((student) => {
    const profile = student.studentProfile ?? {};
    return {
      id: student._id,
      fullName: student.fullName,
      email: student.email,
      studentId: profile.studentId ?? null,
      studentType: profile.studentType ?? 'Advising Student',
      major: profile.major ?? null,
      currentSemester: profile.currentSemester ?? null,
      academicStanding: profile.academicStanding ?? null,
      assignedAdvisor: profile.assignedAdvisor?.isActive ? {
        id: profile.assignedAdvisor._id,
        fullName: profile.assignedAdvisor.fullName,
        email: profile.assignedAdvisor.email,
      } : null,
      workflowStatus: workflowStates.get(String(student._id))?.status ?? null,
      blockingStep: workflowStates.get(String(student._id))?.blockingStep ?? null,
      lastUpdated: workflowStates.get(String(student._id))?.lastUpdated ?? student.updatedAt ?? null,
    };
  });
  const filteredStudents = requestedWorkflowStatus
    ? result.filter((student) => student.workflowStatus === requestedWorkflowStatus)
    : result;
  const requestedBlockingStep = filter('blockingStep');
  const blockingFilteredStudents = requestedBlockingStep
    ? filteredStudents.filter((student) => student.blockingStep === requestedBlockingStep)
    : filteredStudents;
  return response.json({ count: blockingFilteredStudents.length, students: blockingFilteredStudents });
});

router.get('/:id', async (request, response) => {
  if (!mongoose.isValidObjectId(request.params.id)) return response.status(404).json({ error: 'Advising student not found.' });
  // Opening another Advisor's student permits these reads, not request decisions,
  // Coordinator reassignment or access to another author's private plan drafts.
  const student = await User.findOne({ _id: request.params.id, role: 'advising_student' })
    .select('fullName email studentProfile.studentId studentProfile.major studentProfile.currentSemester studentProfile.academicStanding studentProfile.advisingReasons studentProfile.assignedAdvisor studentProfile.scheduleStatus studentProfile.blockingStep studentProfile.processedSchedule updatedAt')
    .populate({ path: 'studentProfile.assignedAdvisor', select: 'fullName email isActive' })
    .populate({ path: 'studentProfile.processedSchedule.term', select: 'name season year' }).lean();
  if (!student) return response.status(404).json({ error: 'Advising student not found.' });
  const workflowStates = await getWorkflowStateMap([student]);
  const profile = student.studentProfile ?? {};
  const processed = profile.processedSchedule;
  const slot = (value) => value ? {
    groupNumber: value.groupNumber ?? null, day: value.day ?? null,
    startTime: value.startTime ?? null, endTime: value.endTime ?? null, room: value.room ?? null,
    ...(value.meetings?.length ? { meetings: value.meetings.map(({ day, startTime, endTime, room }) => ({ day, startTime, endTime, room })) } : {}),
  } : null;
  const processedSchedule = processed?.processedAt ? {
    processedAt: processed.processedAt,
    term: processed.term ? { name: processed.term.name, season: processed.term.season, year: processed.term.year } : null,
    groupNumber: processed.groupNumber ?? null,
    courses: (processed.courses ?? []).map((course) => ({
      courseCode: course.courseCode ?? null, courseName: course.courseName ?? null, creditHours: course.creditHours ?? null,
      lecture: slot(course.lecture), tutorial: slot(course.tutorial), lab: slot(course.lab),
    })),
  } : null;
  return response.json({ student: {
    id: student._id, fullName: student.fullName, email: student.email,
    studentId: profile.studentId ?? null, major: profile.major ?? null,
    currentSemester: profile.currentSemester ?? null, academicStanding: profile.academicStanding ?? null,
    advisingReasons: profile.advisingReasons == null ? null : profile.advisingReasons.map((value) => ({ value, label: ADVISING_REASONS[value] ?? value })),
    assignedAdvisor: profile.assignedAdvisor?.isActive ? {
      id: profile.assignedAdvisor._id, fullName: profile.assignedAdvisor.fullName, email: profile.assignedAdvisor.email,
    } : null,
    workflowStatus: workflowStates.get(String(student._id))?.status ?? null,
    blockingStep: workflowStates.get(String(student._id))?.blockingStep ?? null,
    lastUpdated: workflowStates.get(String(student._id))?.lastUpdated ?? student.updatedAt ?? null, processedSchedule,
  } });
});

router.use((error, _request, response, _next) => {
  console.error('Advising student directory failed:', error.message);
  return response.status(500).json({ error: 'Unable to load advising students. Please try again.' });
});

export default router;
