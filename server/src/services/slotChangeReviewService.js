import mongoose from 'mongoose';
import User from '../models/User.js';
import SlotChangeRequest from '../models/SlotChangeRequest.js';
import AdvisingRequest from '../models/AdvisingRequest.js';
import Notification from '../models/Notification.js';

function fail(message, status) { throw Object.assign(new Error(message), { status }); }

export function validateSlotChangeDecision(body = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('Provide a decision and the current request revision.', 400);
  if (!['approved', 'rejected'].includes(body.status)) fail('Choose approve or reject.', 400);
  if (body.responseNote != null && typeof body.responseNote !== 'string') fail('Response note must be text.', 400);
  const responseNote = (body.responseNote ?? '').trim();
  if (responseNote.length > 1000) fail('Response note must be 1000 characters or fewer.', 400);
  if (typeof body.revision !== 'string' || !Number.isFinite(Date.parse(body.revision))) fail('Provide the current request revision.', 400);
  return { status: body.status, responseNote, revision: new Date(body.revision) };
}

export function mayReviewSlotChange(actor, student) {
  return Boolean(student?.role === 'advising_student' && student.isActive &&
    (actor.role === 'coordinator' || (actor.role === 'advisor' &&
      String(student.studentProfile?.assignedAdvisor) === String(actor.id))));
}

export async function reviewSlotChange(requestId, actor, body) {
  const decision = validateSlotChangeDecision(body);
  if (!mongoose.isValidObjectId(requestId)) fail('Slot-change request not found.', 404);
  return mongoose.connection.transaction(async (session) => {
    const request = await SlotChangeRequest.findById(requestId).session(session);
    if (!request) fail('Slot-change request not found.', 404);
    const student = await User.findById(request.student).select('role isActive studentProfile.assignedAdvisor').session(session);
    if (!mayReviewSlotChange(actor, student)) fail('Only the assigned Advisor or a Coordinator may review this active advising student\'s request.', 403);
    // Lock the student so reassignment/deactivation cannot race a decision.
    await User.updateOne({ _id: student._id }, { $inc: { __v: 1 } }, { session, timestamps: false });
    const reviewed = await SlotChangeRequest.findOneAndUpdate({ _id: requestId, status: 'pending', updatedAt: decision.revision },
      { $set: { status: decision.status, responseNote: decision.responseNote, reviewedBy: actor.id, reviewedAt: new Date() } },
      { new: true, runValidators: true, session });
    if (!reviewed) fail('This request changed or is no longer pending. Refresh before reviewing.', 409);
    await AdvisingRequest.updateOne({ sourceModel: 'SlotChangeRequest', sourceId: request._id },
      { $set: { student: request.student, type: 'slot_change', status: decision.status } }, { upsert: true, runValidators: true, session });
    await Notification.updateOne({ eventKey: `slot-change:${request._id}:decision` }, { $setOnInsert: {
      userId: request.student, title: `Slot-change request ${decision.status}`,
      message: `Your slot-change request was ${decision.status}. Open Slot-change requests to view the response.`,
      eventKey: `slot-change:${request._id}:decision`,
    } }, { upsert: true, runValidators: true, session });
    return reviewed;
  });
}
