// Test helper: undoes a completed whole-schedule swap, putting a test scenario back as it was.
// The two students swap groups and timetables back, the request is re-opened, both statuses are
// restored, and the two "Schedule swap completed" notifications are removed.
//
//   node src/scripts/revertSwap.js                    dry run for the most recently completed swap
//   node src/scripts/revertSwap.js <requestId>        dry run for that swap
//   node src/scripts/revertSwap.js [<requestId>] --apply
//
// It refuses (and changes nothing) unless both students still hold each other's groups, i.e. nothing
// else has moved them since the swap.
import 'dotenv/config';
import mongoose from 'mongoose';

const APPLY = process.argv.includes('--apply');
const requestId = process.argv.slice(2).find((arg) => !arg.startsWith('--'));
const STATUS_FOR_REQUEST = { Open: 'Swap Request Open', Withdrawn: 'Swap Withdrawn', Expired: 'Swap Expired', Completed: 'Swap Completed' };

async function main() {
  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection.db;
  const swaps = db.collection('schedule_swap_requests');
  const users = db.collection('users');
  const notifications = db.collection('notifications');

  const request = requestId
    ? await swaps.findOne({ _id: new mongoose.Types.ObjectId(requestId), status: 'Completed' })
    : await swaps.find({ status: 'Completed' }).sort({ completedAt: -1 }).limit(1).next();
  if (!request) throw new Error(requestId ? 'That request is not a completed swap.' : 'There is no completed swap to revert.');

  const [requester, completer] = await Promise.all([
    users.findOne({ _id: request.student }), users.findOne({ _id: request.completedBy }),
  ]);
  const held = (user) => String(user?.studentProfile?.processedSchedule?.templateId);
  // After the swap the requester holds the completer's old group, and the completer holds the request's.
  if (held(completer) !== String(request.currentTemplate) || held(requester) === String(request.currentTemplate)) {
    throw new Error('These students have moved since the swap; reverting it would not restore the scenario. Nothing changed.');
  }
  // The completer's status before the swap: from their own latest request, otherwise just assigned.
  const ownLatest = await swaps.find({ student: completer._id, _id: { $ne: request._id } }).sort({ createdAt: -1 }).limit(1).next();
  const completerStatus = STATUS_FOR_REQUEST[ownLatest?.status] ?? 'Schedule Assigned';
  const eventKeys = [`swap-request:${request._id}:completed:requester`, `swap-request:${request._id}:completed:completer`];

  console.log(`Swap ${request._id}, completed ${request.completedAt?.toISOString()}:`);
  console.log(`  ${requester.fullName}: Group ${requester.studentProfile.processedSchedule.groupNumber} → back to Group ${completer.studentProfile.processedSchedule.groupNumber}, status "Swap Request Open"`);
  console.log(`  ${completer.fullName}: Group ${completer.studentProfile.processedSchedule.groupNumber} → back to Group ${requester.studentProfile.processedSchedule.groupNumber}, status "${completerStatus}"`);
  console.log(`  Request re-opened; ${await notifications.countDocuments({ eventKey: { $in: eventKeys } })} "swap completed" notification(s) removed.`);
  if (!APPLY) { console.log('Dry run: nothing written. Add --apply.'); return; }

  const session = await mongoose.startSession();
  await session.withTransaction(async () => {
    const scheduleOf = (user) => user.studentProfile.processedSchedule;
    const fields = (schedule) => ({
      'studentProfile.processedSchedule.templateId': schedule.templateId,
      'studentProfile.processedSchedule.groupNumber': schedule.groupNumber,
      'studentProfile.processedSchedule.courses': schedule.courses,
      'studentProfile.standardScheduleGroup': schedule.templateId,
    });
    await users.updateOne({ _id: requester._id }, { $set: { ...fields(scheduleOf(completer)), 'studentProfile.scheduleStatus': 'Swap Request Open' } }, { session });
    await users.updateOne({ _id: completer._id }, { $set: { ...fields(scheduleOf(requester)), 'studentProfile.scheduleStatus': completerStatus } }, { session });
    await swaps.updateOne({ _id: request._id }, { $set: { status: 'Open' }, $unset: { completedBy: '', completedAt: '', completedGroup: '' } }, { session });
    await notifications.deleteMany({ eventKey: { $in: eventKeys } }, { session });
  });
  await session.endSession();
  console.log('Reverted.');
}

main()
  .catch((error) => { console.error(error.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
