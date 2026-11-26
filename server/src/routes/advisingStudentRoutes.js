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
import { buildAdvisingStudentOverview } from '../services/advisingStudentOverview.js';
import { sendError } from '../utils/userFacingError.js';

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
  const filters = {};
  for (const key of ['advisor', 'major', 'semester', 'academicStanding', 'advisingReason', 'workflowStatus', 'blockingStep', 'accountStatus', 'pendingRequestType']) {
    const value = request.query[key];
    const values = value === undefined ? [] : Array.isArray(value) ? value : [value];
    if (values.length > 100 || values.some((item) => typeof item !== 'string' || item.length > 200)) {
      return response.status(400).json({ error: `Invalid ${key} filter.` });
    }
    filters[key] = [...new Set(values.map((item) => item.trim()).filter(Boolean))];
  }
  // OR within each checkbox filter; AND between separate filter fields.
  if (filters.advisor.length) {
    const advisors = [];
    for (const advisor of filters.advisor) {
      if (advisor === 'unassigned') advisors.push(null);
      else if (advisor === 'me') advisors.push(new mongoose.Types.ObjectId(request.authenticatedUserId));
      else if (mongoose.isValidObjectId(advisor)) advisors.push(new mongoose.Types.ObjectId(advisor));
      else return response.status(400).json({ error: 'Select a valid Advisor filter.' });
    }
    query['studentProfile.assignedAdvisor'] = { $in: advisors };
  }
  for (const [key, field] of [['major', 'major'], ['semester', 'currentSemester'], ['academicStanding', 'academicStanding']]) {
    if (filters[key].length) query[`studentProfile.${field}`] = { $in: filters[key] };
  }
  if (filters.accountStatus.some((status) => !['active', 'inactive'].includes(status))) {
    return response.status(400).json({ error: 'Select a valid account status.' });
  }
  if (filters.accountStatus.length) query.isActive = { $in: filters.accountStatus.map((status) => status === 'active') };
  const requestedWorkflowStatuses = filters.workflowStatus;
  if (requestedWorkflowStatuses.some((status) => !ADVISING_STUDENT_WORKFLOW_STATUSES.includes(status))) {
    return response.status(400).json({ error: 'Select a valid workflow status.' });
  }
  if (filters.advisingReason.length) {
    if (filters.advisingReason.some((reason) => !Object.hasOwn(ADVISING_REASONS, reason))) return response.status(400).json({ error: 'Select a valid advising reason.' });
    query['studentProfile.advisingReasons'] = { $in: filters.advisingReason };
  }
  if (filters.pendingRequestType.length) {
    if (filters.pendingRequestType.some((type) => !Object.hasOwn(ADVISING_REQUEST_TYPES, type))) return response.status(400).json({ error: 'Select a valid pending-request type.' });
    query._id = { $in: await AdvisingRequest.distinct('student', { status: 'pending', type: { $in: filters.pendingRequestType } }) };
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
    .select('fullName email role isActive studentProfile.studentId studentProfile.studentType studentProfile.major studentProfile.currentSemester studentProfile.academicStanding studentProfile.assignedAdvisor studentProfile.scheduleStatus studentProfile.blockingStep studentProfile.processedSchedule.processedAt updatedAt')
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
      // The directory shows account status and filters by it, so the list must report it.
      isActive: student.isActive !== false,
      workflowStatus: workflowStates.get(String(student._id))?.status ?? null,
      blockingStep: workflowStates.get(String(student._id))?.blockingStep ?? null,
      lastUpdated: workflowStates.get(String(student._id))?.lastUpdated ?? student.updatedAt ?? null,
    };
  });
  const filteredStudents = requestedWorkflowStatuses.length
    ? result.filter((student) => requestedWorkflowStatuses.includes(student.workflowStatus))
    : result;
  const requestedBlockingSteps = filters.blockingStep;
  const blockingFilteredStudents = requestedBlockingSteps.length
    ? filteredStudents.filter((student) => requestedBlockingSteps.includes(student.blockingStep))
    : filteredStudents;
  return response.json({ count: blockingFilteredStudents.length, students: blockingFilteredStudents });
});

router.get('/:id', async (request, response) => {
  if (!mongoose.isValidObjectId(request.params.id)) return response.status(404).json({ error: 'Advising student not found.' });
  // Opening another Advisor's student permits these reads, not request decisions,
  // Coordinator reassignment or access to another author's private plan drafts.
  const student = await User.findOne({ _id: request.params.id, role: 'advising_student' })
    .select('fullName email role studentProfile.studentId studentProfile.major studentProfile.currentSemester studentProfile.academicStanding studentProfile.advisingReasons studentProfile.assignedAdvisor studentProfile.scheduleStatus studentProfile.blockingStep studentProfile.processedSchedule updatedAt')
    .populate({ path: 'studentProfile.assignedAdvisor', select: 'fullName email isActive' })
    .populate({ path: 'studentProfile.processedSchedule.term', select: 'name season year' }).lean();
  if (!student) return response.status(404).json({ error: 'Advising student not found.' });
  const workflowStates = await getWorkflowStateMap([student]);
  const overview = await buildAdvisingStudentOverview(student._id);
  if (!overview) return response.status(404).json({ error: 'Advising student not found.' });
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
    ...overview,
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
  return sendError(response, error, 'loading advising students', 500);
});

export default router;
