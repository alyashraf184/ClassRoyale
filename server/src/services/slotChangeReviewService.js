import mongoose from 'mongoose';
import User from '../models/User.js';
import ScheduleDraft from '../models/ScheduleDraft.js';
import CourseOffering from '../models/CourseOffering.js';
import SlotChangeRequest from '../models/SlotChangeRequest.js';
import Notification from '../models/Notification.js';
import { SLOT_TYPES, meetingsOf, snapshotGroup } from './scheduleMeetings.js';
import { draftFingerprint, validMeeting } from './scheduleVisibility.js';
import { SlotChangeError, compareSlotAlternatives, syncDirectory } from './slotChangeService.js';

const id = (value) => String(value?._id ?? value);
const fail = (status, message) => { throw new SlotChangeError(status, message); };
const meetingText = (group) => meetingsOf(group).map((m) => `${m.day} ${m.startTime}–${m.endTime}`).join(', ');

export function validateSlotChangeDecision(body = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'Choose approve or reject.');
  if (!['approved', 'rejected'].includes(body.status)) fail(400, 'Choose approve or reject.');
  if (body.note != null && typeof body.note !== 'string') fail(400, 'The note must be text.');
  const note = (body.note ?? '').trim();
  if (note.length > 500) fail(400, 'The note must be at most 500 characters.');
  if (typeof body.revision !== 'string' || !Number.isFinite(Date.parse(body.revision))) fail(400, 'Refresh the request and try again.');
  const groupNumber = typeof body.groupNumber === 'string' ? body.groupNumber.trim() : '';
  if (body.status === 'approved' && !groupNumber) fail(400, 'Choose the replacement group to approve.');
  return { status: body.status, note, revision: body.revision, groupNumber };
}

// The assigned Advisor or any Coordinator decides requests of an active advising student.
export function mayReviewSlotChange(actor, student) {
  return Boolean(student?.role === 'advising_student' && student.isActive &&
    (actor.role === 'coordinator' || (actor.role === 'advisor' &&
      String(student.studentProfile?.assignedAdvisor) === String(actor.id))));
}

// Requirement 48. Rejecting records the note. Approving names the exact replacement group, then in
// one transaction re-checks that the student still holds the requested slot, that the new group has
// a seat and no clash with the rest of the schedule, moves the student, and moves one seat from the
// old group to the new one. The schedule keeps its review mark so it stays Ready for Student Review.
export async function decideSlotChange(requestId, actor, body) {
  const decision = validateSlotChangeDecision(body);
  if (!mongoose.isValidObjectId(requestId)) fail(404, 'Request not found.');
  return mongoose.connection.transaction(async (session) => {
    const request = await SlotChangeRequest.findById(requestId).session(session);
    if (!request) fail(404, 'Request not found.');
    const student = await User.findById(request.student).select('fullName role isActive studentProfile.assignedAdvisor').session(session);
    if (!mayReviewSlotChange(actor, student)) fail(403, 'Only the student\'s assigned Advisor or a Coordinator can decide this request.');
    if (request.status !== 'pending') fail(409, `This request was already ${request.status}.`);
    if (request.updatedAt.toISOString() !== decision.revision) fail(409, 'This request changed. Refresh before deciding.');
    const reviewer = await User.findById(actor.id).select('fullName role').session(session);
    const [type, label, countField] = SLOT_TYPES.find(([key]) => key === request.componentType);
    let replacement = null;

    if (decision.status === 'approved') {
      const draft = await ScheduleDraft.findOne({ _id: request.draft, finalizedAt: null }).session(session);
      if (!draft) fail(409, 'The student\'s schedule was processed or replaced, so this slot can no longer change. Reject the request instead.');
      const index = draft.courses.findIndex((course) => id(course.course) === id(request.course));
      const current = draft.courses[index]?.[type];
      if (!current?.groupNumber || current.groupNumber !== request.currentSlot.groupNumber) {
        fail(409, `The student is no longer in ${label} group ${request.currentSlot.groupNumber} of ${request.courseCode}. Reject this request or refresh.`);
      }
      if (decision.groupNumber === current.groupNumber) fail(400, 'Choose a group other than the student\'s current one.');
      const offering = await CourseOffering.findOne({ term: request.term, course: request.course }).session(session);
      if (!offering?.isPublished) fail(409, `${request.courseCode} is not published this term.`);
      const target = offering.groups.findIndex((group) => group.type === label && group.groupNumber === decision.groupNumber);
      if (target < 0) fail(404, `${request.courseCode} has no ${label.toLowerCase()} group ${decision.groupNumber}.`);
      const group = offering.groups[target];
      if (meetingsOf(group).length !== offering[countField] || !meetingsOf(group).every(validMeeting)) {
        fail(409, `${label} group ${group.groupNumber} has incomplete meeting times. Fix the offering first.`);
      }
      // Capacity and clashes are re-checked here, not trusted from the comparison the reviewer saw.
      if ((group.assignedCount ?? 0) >= group.maxCapacity) fail(409, `${label} group ${group.groupNumber} is now full. Choose another group.`);
      const before = draft.courses.map((course) => course.toObject());
      const check = compareSlotAlternatives({ courses: before, courseId: request.course, componentType: type, offering: offering.toObject() });
      const clashes = check?.alternatives.find((alternative) => alternative.groupNumber === group.groupNumber)?.clashes ?? [];
      if (clashes.length) {
        const first = clashes[0];
        fail(409, `${label} group ${group.groupNumber} clashes with ${first.courseCode} ${first.type} (${first.day} ${first.startTime}–${first.endTime}).`);
      }

      await CourseOffering.updateOne({ _id: offering._id, [`groups.${target}.groupNumber`]: group.groupNumber, [`groups.${target}.type`]: label },
        { $inc: { [`groups.${target}.assignedCount`]: 1 } }, { session });
      const old = offering.groups.findIndex((candidate) => candidate.type === label && candidate.groupNumber === current.groupNumber);
      if (old >= 0) {
        // Older drafts may predate seat counting; never make a count negative.
        await CourseOffering.updateOne({ _id: offering._id, [`groups.${old}.assignedCount`]: { $gt: 0 } },
          { $inc: { [`groups.${old}.assignedCount`]: -1 } }, { session });
      }

      replacement = snapshotGroup(group);
      const after = before.map((course, position) => (position === index ? { ...course, [type]: replacement } : course));
      // Keep the review: refresh the fingerprints that marked this exact schedule as reviewed.
      const offerings = await CourseOffering.find({ term: draft.term, course: { $in: before.map((course) => course.course) } }).session(session).lean();
      const plain = draft.toObject();
      const oldPrint = draftFingerprint(plain, offerings);
      const newPrint = draftFingerprint({ ...plain, courses: after }, offerings);
      const set = { courses: after };
      if (draft.reviewFingerprint === oldPrint) set.reviewFingerprint = newPrint;
      if (draft.validatedFingerprint === oldPrint) set.validatedFingerprint = newPrint;
      const written = await ScheduleDraft.updateOne({ _id: draft._id, updatedAt: draft.updatedAt, finalizedAt: null }, { $set: set }, { session, runValidators: true, keepReview: true });
      if (!written.matchedCount) fail(409, 'The student\'s schedule changed while saving. Refresh and try again.');
    }

    const decided = await SlotChangeRequest.findOneAndUpdate({ _id: request._id, status: 'pending' }, { $set: {
      status: decision.status,
      response: { note: decision.note, respondedBy: reviewer?._id ?? actor.id, respondedByName: reviewer?.fullName ?? null,
        respondedByRole: reviewer?.role ?? actor.role, respondedAt: new Date(),
        replacementSlot: replacement ? { groupNumber: replacement.groupNumber, meetings: replacement.meetings } : null },
    } }, { new: true, runValidators: true, session }).lean();
    if (!decided) fail(409, 'This request is no longer pending. Refresh before deciding.');
    await syncDirectory(decided, session);

    const component = `${request.courseCode} ${label.toLowerCase()}`;
    const message = decision.status === 'approved'
      ? `Your request to change your ${component} was approved. You moved from Group ${request.currentSlot.groupNumber} to Group ${replacement.groupNumber} (${meetingText(replacement)}).`
      : `Your request to change your ${component} (Group ${request.currentSlot.groupNumber}) was rejected. Your slot stays the same.`;
    await Notification.updateOne({ eventKey: `slot-change:${request._id}:decision` }, { $setOnInsert: {
      userId: request.student, title: `Slot-change request ${decision.status}`,
      message: decision.note ? `${message} Note: ${decision.note}` : message,
      eventKey: `slot-change:${request._id}:decision`,
    } }, { upsert: true, runValidators: true, session });
    return decided;
  });
}
