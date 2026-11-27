
import { Router } from 'express';
import User from '../models/User.js';
import mongoose from 'mongoose';
import ScheduleDraft from '../models/ScheduleDraft.js';
import SlotChangeRequest from '../models/SlotChangeRequest.js';
import { selectVisibleSchedule } from '../services/scheduleVisibility.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import StandardScheduleTemplate from '../models/StandardScheduleTemplate.js';
import CourseOffering from '../models/CourseOffering.js';
import { isCompleteDraft } from '../services/scheduleVisibility.js';
import { assessDraft } from '../services/draftReviewService.js';
import { snapshotGroup } from '../services/scheduleMeetings.js';
import { notifyScheduleReviewReady, notifyScheduleReviewReopened, notifyScheduleProcessed } from '../services/studentNotificationService.js';

import { assignDraftGroups } from '../services/draftAssignmentService.js';
import { getMandatoryCourseSelection, saveMandatoryCourseSelection } from '../services/mandatoryCourseSelectionService.js';
import { getBachelorProjectSelection, saveBachelorProjectSelection } from '../services/bachelorProjectService.js';

// Requirement 62
import Term from '../models/Term.js';
import AdvisorMembership from '../models/AdvisorMembership.js';
import { findSchedulingTerm } from '../services/enrolledTerm.js';

// Requirement 123
import { recordScheduleActivity } from '../services/scheduleActivityHistoryService.js';
import { sendError } from '../utils/userFacingError.js';

const router = Router();
const STUDENT_ROLES = ['normal_student', 'advising_student'];

async function validProcessedSchedule(student) {
  const processed = student?.studentProfile?.processedSchedule;
  if (!processed?.processedAt || (!processed.courses?.length && !processed.bachelorProject?.season)) return false;
  if (student.role === 'normal_student' && !await StandardScheduleTemplate.exists({ _id: processed.templateId, isPublished: true })) return false;
  const sources = await CourseOffering.find({ term: processed.term?._id ?? processed.term, course: { $in: processed.courses.map((c) => c.course) } }).lean();
  return isCompleteDraft({ courses: processed.courses, bachelorProject: processed.bachelorProject, term: processed.term, requiredCourses: [] }, sources, { requireValidation: false });
}

async function currentSchedule(req, res, staff = false) {
  try {
    const id = staff ? req.params.id : req.authenticatedUserId;
    if (!mongoose.isValidObjectId(id)) return res.status(404).json({ error: 'Student not found.' });
    const student = await User.findOne({ _id: id, role: { $in: STUDENT_ROLES } })
      .select('fullName email role studentProfile')
      .populate('studentProfile.processedSchedule.term', 'name season year').lean();
    if (!student) return res.status(404).json({ error: 'Student not found.' });
    if (req.authenticatedUserRole === 'advisor' && student.role !== 'advising_student') return res.status(403).json({ error: 'Advisors may view advising students only.' });
    const draft = student.role === 'advising_student' ? await ScheduleDraft.findOne({ student: id, finalizedAt: null })
      .sort({ updatedAt: -1, _id: -1 }).populate('term', 'name season year').lean() : null;
    // Review authorization must still belong to an Advisor or Coordinator.
    if (draft?.readyForStudentReviewBy && !staff) {
      const reviewer = await User.exists({ _id: draft.readyForStudentReviewBy, role: { $in: ['advisor', 'coordinator'] } });
      if (!reviewer) draft.readyForStudentReviewAt = null;
    }
    const assessment = await assessDraft(draft);
    if (draft && (!assessment.complete || !assessment.reviewerValid)) draft.readyForStudentReviewAt = null;
    if (student.studentProfile?.processedSchedule && !await validProcessedSchedule(student)) student.studentProfile.processedSchedule = null;
    const schedule = selectVisibleSchedule(student, draft, staff, assessment.offerings);
    if (!schedule) return res.status(404).json({ error: 'No schedule is available for viewing yet.' });
    const profile = student.studentProfile || {};
    // Explicit projection keeps validation and workflow metadata private.
    return res.json({ student: { id: student._id, fullName: student.fullName, email: student.email, studentId: profile.studentId, major: profile.major, currentSemester: profile.currentSemester },
      schedule: { status: schedule.status, term: schedule.term, groupNumber: schedule.groupNumber, courses: schedule.courses,
        bachelorProject: schedule.bachelorProject ? {
          season: schedule.bachelorProject.season,
          selectedAt: schedule.bachelorProject.selectedAt,
        } : null,
        processedAt: schedule.processedAt || null, updatedAt: schedule.updatedAt || null },
      ...(staff && schedule.status === 'processed' && student.role === 'advising_student' ? {
        processing: { revision: schedule.processedAt, canReopen: ['advisor', 'coordinator'].includes(req.authenticatedUserRole) },
      } : {}),
      ...(staff && draft && schedule.status !== 'processed' ? { review: { draftId: draft._id, revision: draft.updatedAt,
        mandatoryCourseSelectionCompleted: draft.mandatoryCourseSelectionCompleted === true,
        removableCourseCodes: assessment.removableCourseCodes,
        deferredMandatory: assessment.deferredMandatory ?? [],
        ...(['advisor', 'coordinator'].includes(req.authenticatedUserRole) ? { creditHours: assessment.creditHours } : {}),
        complete: assessment.complete, issues: assessment.issues,
        pendingSlotChanges: await SlotChangeRequest.countDocuments({ student: student._id, status: 'pending' }),
        canEdit: ['advisor', 'coordinator'].includes(req.authenticatedUserRole),
        offerings: assessment.offerings.map((o) => ({ course: o.course._id, code: o.course.code,
          groups: o.groups.map((g) => ({ type: g.type, groupNumber: g.groupNumber, ...snapshotGroup(g), remainingCapacity: Math.max(0, g.maxCapacity - g.assignedCount) })) })) } } : {}) });
  } catch (error) {
    return sendError(res, error, 'loading the schedule', 500);
  }
}

// Requirement 62: Create an open draft schedule for an advising student.
router.post(
  '/students/:id/draft',
  requireAuth,
  requireRole('advisor', 'coordinator'),
  async (req, res) => {
    try {
      const studentId = req.params.id;
      const termId = req.body?.termId;

      if (!mongoose.isValidObjectId(studentId)) {
        return res.status(400).json({
          error: 'Invalid student ID.'
        });
      }

      if (!mongoose.isValidObjectId(termId)) {
        return res.status(400).json({
          error: 'Please select a valid term.'
        });
      }

      // Advisors must have an active advising membership.
      if (req.authenticatedUserRole === 'advisor') {
        const membership = await AdvisorMembership.exists({
          advisor: req.authenticatedUserId,
          status: 'active'
        });

        if (!membership) {
          return res.status(403).json({
            error: 'Active advising membership is required.'
          });
        }
      }

      // Only active advising students can receive a new draft.
      const student = await User.findOne({
        _id: studentId,
        role: 'advising_student',
        isActive: true
      });

      if (!student) {
        return res.status(404).json({
          error: 'Active advising student not found.'
        });
      }

      // Requirement 62 allows any Advisor or Coordinator, not just the assigned Advisor,
      // like every other draft-building step (requirements 63-82).

      // Verify that the academic term exists.
      const term = await Term.findById(termId);

      if (!term) {
        return res.status(404).json({
          error: 'Term not found.'
        });
      }

      // Only the term being scheduled now: later terms have no offerings or groups to build
      // or process a schedule from yet, and ended terms are over.
      const schedulingTerm = await findSchedulingTerm();
      if (String(term._id) !== String(schedulingTerm?._id)) {
        return res.status(400).json({
          error: schedulingTerm
            ? `Drafts can only be created for ${schedulingTerm.name}, the term being scheduled now.`
            : 'No term is being scheduled now.',
        });
      }

      // Do not replace an existing open draft.
      const existingDraft = await ScheduleDraft.findOne({
        student: studentId,
        finalizedAt: null
      });

      if (existingDraft) {
        return res.status(409).json({
          error: 'An open draft schedule already exists for this student.',
          draftId: existingDraft._id
        });
      }

      // A processed term changes only through Reopen (which keeps the reason in the activity
      // history); a second draft for it would hide the processed schedule and later overwrite it.
      const processed = student.studentProfile?.processedSchedule;
      if (processed?.processedAt && String(processed.term) === String(term._id)) {
        return res.status(409).json({
          error: `${student.fullName}'s ${term.name} schedule is already processed. Reopen it to make changes.`,
          processedTerm: term.name,
        });
      }

      // Student preferences are optional.
      // The draft starts empty and remains open for editing.
      const draft = await ScheduleDraft.create({
        student: studentId,
        term: termId,
        courses: [],
        requiredCourses: [],
        mandatoryCourseSelectionCompleted: false,
        bachelorProject: null,
        finalizedAt: null,
        validatedAt: null,
        readyForStudentReviewAt: null,
        readyForStudentReviewBy: null
      });

      return res.status(201).json({
        message: 'Open draft schedule created successfully.',
        draft: {
          id: draft._id,
          student: draft.student,
          term: draft.term,
          status: 'open',
          courses: draft.courses,
          createdAt: draft.createdAt
        }
      });

    } catch (error) {
      // A simultaneous request created the open draft after the check above.
      if (error.code === 11000) {
        return res.status(409).json({ error: 'An open draft schedule already exists for this student.' });
      }
      console.error('Unable to create draft schedule:', error.message);

      return res.status(500).json({
        error: 'Unable to create draft schedule.'
      });
    }
  }
);

router.get('/me/current', requireAuth, requireRole(...STUDENT_ROLES), (req, res) => currentSchedule(req, res));
router.get('/students/:id/current', requireAuth, requireRole('advisor', 'coordinator', 'administrator'), (req, res) => currentSchedule(req, res, true));

async function editableDraft(req) {
  if (!mongoose.isValidObjectId(req.params.id)) return null;
  const student = await User.exists({ _id: req.params.id, role: 'advising_student' });
  return student ? ScheduleDraft.findOne({ student: req.params.id, finalizedAt: null }).sort({ updatedAt: -1, _id: -1 }) : null;
}

router.post('/students/:id/review-ready', requireAuth, requireRole('advisor', 'coordinator'), async (req, res) => {
  try {
    const draft = await editableDraft(req);
    if (!draft) return res.status(404).json({ error: 'Open advising draft not found.' });
    if (String(draft.updatedAt.toISOString()) !== req.body.revision) return res.status(409).json({ error: 'The draft changed. Refresh before reviewing.' });
    const assessment = await assessDraft(draft.toObject());
    if (!assessment.complete) return res.status(400).json({ error: 'The draft is incomplete or has a blocking issue.', issues: assessment.issues });
    const result = await ScheduleDraft.updateOne({ _id: draft._id, updatedAt: draft.updatedAt, finalizedAt: null }, { $set: {
      validatedAt: new Date(), validatedFingerprint: assessment.fingerprint, reviewFingerprint: assessment.fingerprint,
      readyForStudentReviewAt: new Date(), readyForStudentReviewBy: req.authenticatedUserId,
    } });
    if (!result.matchedCount) return res.status(409).json({ error: 'The draft changed. Refresh before reviewing.' });
    try { await notifyScheduleReviewReady(req.params.id, draft._id, draft.updatedAt.toISOString()); }
    catch (error) { console.error('Unable to notify student about ready schedule:', error.message); }
    return res.json({ message: 'Ready for Student Review.' });
  } catch (error) { return sendError(res, error, 'marking the draft ready', 500); }
}

);

for (const action of ['process', 'reopen']) {
  router.post(`/students/:id/${action}`, requireAuth, requireRole('advisor', 'coordinator'), async (req, res) => {
    let event;
    try {
      if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Advising student not found.' });
      const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
      if (action === 'reopen' && (!reason || reason.length > 2000)) return res.status(400).json({ error: 'Provide a reopen reason of 1 to 2000 characters.' });
      event = await mongoose.connection.transaction(async (session) => {
        const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
        const student = await User.findOne({ _id: req.params.id, role: 'advising_student' }).session(session);
        if (!student) fail(404, 'Advising student not found.');
        // Requirement 123: every processing and reopening is recorded with the student ID.
        if (!student.studentProfile?.studentId) fail(400, `${student.fullName} has no student ID, so this action cannot be recorded in the schedule activity history. Add the student ID to the profile first.`);
        const processed = student.studentProfile?.processedSchedule;
        const draft = await ScheduleDraft.findOne({ student: student._id, finalizedAt: action === 'process' ? null : processed?.processedAt ?? null })
          .sort({ updatedAt: -1, _id: -1 }).session(session);
        if (!draft || (action === 'reopen' && !processed?.processedAt)) fail(409, 'No schedule is available for this action.');
        const revision = action === 'process' ? draft.updatedAt : processed.processedAt;
        if (revision.toISOString() !== req.body.revision) fail(409, 'The schedule changed. Refresh before continuing.');
        const at = new Date();
        if (action === 'process') {
          const assessment = await assessDraft(draft.toObject());
          if (!assessment.complete) fail(400, 'The schedule is incomplete or has a blocking issue.');
          // Requirement 80: every slot-change request must be decided first.
          const pendingSlotChanges = await SlotChangeRequest.countDocuments({ student: student._id, status: 'pending' }).session(session);
          if (pendingSlotChanges) fail(409, `${student.fullName} has ${pendingSlotChanges === 1 ? 'a pending slot-change request' : `${pendingSlotChanges} pending slot-change requests`}. Approve or reject ${pendingSlotChanges === 1 ? 'it' : 'them'} before processing the schedule.`);
          student.studentProfile.processedSchedule = { processedAt: at, term: draft.term, groupNumber: draft.groupNumber,
            courses: draft.courses.toObject(), bachelorProject: draft.bachelorProject };
          student.studentProfile.scheduleStatus = 'Processed';
          draft.finalizedAt = at;
        } else {
          if (await ScheduleDraft.exists({ student: student._id, finalizedAt: null }).session(session)) fail(409, 'An open draft already exists.');
          student.studentProfile.processedSchedule = null;
          student.studentProfile.scheduleStatus = 'Draft';
          draft.finalizedAt = null;
          draft.validatedAt = null; draft.validatedFingerprint = null;
          draft.readyForStudentReviewAt = null; draft.readyForStudentReviewBy = null; draft.reviewFingerprint = null;
        }

        // Requirement 123: Automatically record schedule processing and reopening.
        // This runs in the same transaction as the schedule update.
        const staff = await User.findById(req.authenticatedUserId)
          .select('fullName email role')
          .session(session);

        if (!staff) fail(403, 'Staff member not found.');

        const workflowHistory = draft.workflowHistory ?? [];
        const previousProcessedCount = workflowHistory.filter(
          (entry) => entry.action === 'processed'
        ).length;
        const previousReopenedCount = workflowHistory.filter(
          (entry) => entry.action === 'reopened'
        ).length;

        const scheduleVersion = action === 'process'
          ? Math.max(previousProcessedCount, previousReopenedCount) + 1
          : Math.max(previousProcessedCount, 1);

        draft.workflowHistory.push({ action: action === 'process' ? 'processed' : 'reopened', actor: req.authenticatedUserId, at, ...(action === 'reopen' ? { reason } : {}) });

        await recordScheduleActivity({
          student,
          staff,
          action: action === 'process' ? 'Processed' : 'Reopened',
          scheduleVersion,
          reason: action === 'reopen' ? reason : null,
          session,
        });

        await draft.save({ session });
        await student.save({ session });

        return { at, draftId: draft._id, revision: draft.updatedAt.toISOString() };
      });
    } catch (error) {
      // A simultaneous create or reopen left the student with an open draft first.
      if (error.code === 11000) return res.status(409).json({ error: 'An open draft already exists.' });
      const unavailable = error.code === 20 || error.codeName === 'IllegalOperation';
      return res.status(unavailable ? 503 : error.status || 500).json({ error: unavailable
        ? 'Schedule processing requires MongoDB configured as a replica set. No changes were saved.'
        : error.status ? error.message : 'Unable to update the schedule. No changes were saved.' });
    }
    try {
      if (action === 'process') await notifyScheduleProcessed(req.params.id, event.at);
      else await notifyScheduleReviewReopened(req.params.id, event.draftId, event.revision);
    } catch (error) { console.error('Unable to notify student about schedule transition:', error.message); }
    return res.json({ message: action === 'process' ? 'Schedule processed.' : 'Schedule reopened as a draft.' });
  });
}

async function saveDraftAssignments(req, res) {
  let result;
  try {
    result = await assignDraftGroups(req.params.id, req.params.courseId && !req.params.slotType
      ? { revision: req.body.revision, courses: [{ ...req.body, course: req.params.courseId }] }
      : req.body, req.params.courseId, req.params.slotType ? { type: req.params.slotType, remove: req.method === 'DELETE' } : null);
  } catch (error) {
    const unavailable = error.code === 20 || error.codeName === 'IllegalOperation';
    return res.status(unavailable ? 503 : error.status || 500).json({ error: unavailable
      ? 'Atomic slot assignment requires MongoDB configured as a replica set. No changes were saved.'
      : error.status ? error.message : 'Unable to save draft assignments. No changes were saved.' });
  }
  // Notifications are sent only after commit and cannot turn a committed save into a failure.
  if (result.wasReadyForReview) {
    try { await notifyScheduleReviewReopened(req.params.id, result.draftId, result.revision); }
    catch (error) { console.error('Unable to notify student about changed draft review:', error.message); }
  }
  return res.json({ message: 'Draft assignments saved. Review approval was cleared.' });
}

router.put('/students/:id/draft-groups', requireAuth, requireRole('advisor', 'coordinator'), saveDraftAssignments);
router.put('/students/:id/courses/:courseId/groups', requireAuth, requireRole('advisor', 'coordinator'), saveDraftAssignments);
router.put('/students/:id/courses/:courseId/slots/:slotType', requireAuth, requireRole('advisor', 'coordinator'), saveDraftAssignments);
router.delete('/students/:id/courses/:courseId/slots/:slotType', requireAuth, requireRole('advisor', 'coordinator'), saveDraftAssignments);

router.get('/students/:id/bachelor-project', requireAuth, requireRole('advisor', 'coordinator'), async (req, res) => {
  try {
    const result = await getBachelorProjectSelection(req.params.id);
    if (!result) return res.status(404).json({ error: 'Open advising draft not found.' });
    return res.json(result);
  } catch (error) {
    if (!error.status) console.error('Unable to load bachelor-project selection:', error.message);
    return res.status(error.status || 500).json({ error: error.status ? error.message : 'Unable to load bachelor-project selection.' });
  }
});

router.put('/students/:id/bachelor-project', requireAuth, requireRole('advisor', 'coordinator'), async (req, res) => {
  let result;
  try {
    result = await saveBachelorProjectSelection(req.params.id, req.body);
  } catch (error) {
    const unavailable = error.code === 20 || error.codeName === 'IllegalOperation';
    if (!error.status && !unavailable) console.error('Bachelor-project selection failed:', error.message);
    return res.status(unavailable ? 503 : error.status || 500).json({ error: unavailable
      ? 'Atomic bachelor-project selection requires MongoDB configured as a replica set. No changes were saved.'
      : error.status ? error.message : 'Unable to save bachelor-project selection. No changes were saved.' });
  }
  if (result.wasReadyForReview && result.changed) {
    try { await notifyScheduleReviewReopened(req.params.id, result.draftId, result.revision); }
    catch (error) { console.error('Unable to notify student about changed bachelor project:', error.message); }
  }
  return res.json({ message: 'Bachelor-project selection saved.', revision: result.revision });
});

function selectionFailure(response, error) {
  const unavailable = error.code === 20 || error.codeName === 'IllegalOperation';
  if (!error.status && !unavailable) console.error('Mandatory course selection failed:', error.message);
  return response.status(unavailable ? 503 : error.status || 500).json({ error: unavailable
    ? 'Atomic mandatory-course selection requires MongoDB configured as a replica set. No changes were saved.'
    : error.status ? error.message : 'Unable to save mandatory course selection. No changes were saved.' });
}

router.get('/students/:id/mandatory-courses', requireAuth, requireRole('advisor', 'coordinator'), async (req, res) => {
  try {
    const result = await getMandatoryCourseSelection(req.params.id);
    if (!result) return res.status(404).json({ error: 'Open advising draft not found.' });
    return res.json(result);
  } catch (error) {
    if (!error.status) console.error('Unable to load mandatory course selection:', error.message);
    return res.status(error.status || 500).json({ error: 'Unable to save mandatory course selection.' });
  }
});

router.put('/students/:id/mandatory-courses', requireAuth, requireRole('advisor', 'coordinator'), async (req, res) => {
  try {
    const result = await saveMandatoryCourseSelection(req.params.id, req.body);
    if (result.wasReadyForReview && result.changed) {
      try { await notifyScheduleReviewReopened(req.params.id, result.draftId, result.revision); }
      catch (error) { console.error('Unable to notify student about changed mandatory courses:', error.message); }
    }
    return res.json({ message: 'Mandatory course selection saved.', revision: result.revision });
  } catch (error) {
    return selectionFailure(res, error);
  }
});

router.get('/me/processed-schedule', requireAuth, async (req, res) => {
  try {
    if (!STUDENT_ROLES.includes(req.authenticatedUserRole)) {
      return res.status(403).json({ error: 'Only students have a processed schedule.' });
    }

    const student = await User.findById(req.authenticatedUserId)
      .select('fullName email role studentProfile')
      .populate('studentProfile.processedSchedule.term', 'name season year');

    const profile = student?.studentProfile;
    if (!student || !await validProcessedSchedule(student)) {
      return res.status(404).json({ error: 'No processed schedule is available yet.' });
    }

    const schedule = profile.processedSchedule.toObject
      ? profile.processedSchedule.toObject()
      : profile.processedSchedule;

    res.json({
      student: {
        id: student._id,
        fullName: student.fullName,
        email: student.email,
        studentId: profile.studentId || null,
        major: profile.major || null,
        currentSemester: profile.currentSemester || null,
      },
      schedule,
    });
  } catch (error) {
    sendError(res, error, 'loading your processed schedule', 500);
  }
});

export default router;
