import '../config/loadEnvironment.js';
import mongoose from 'mongoose';
import User from '../models/User.js';
import { getWalletSummary, postWalletTransaction } from '../services/walletService.js';

const DEMO_STUDENT_EMAIL = 'advising.student@student.guc.edu.eg';

// Posted in this order through the wallet service. The source ids are fixed, so the
// service's idempotency rule makes a second run add nothing. Amounts are piastres.
const demoEntries = [
  { kind: 'refund', amountMinor: 150000, occurredAt: '2026-09-02T09:15:00+03:00',
    related: { type: 'request', sourceModel: 'ExtraHoursRequest', sourceId: '64a8900000000000000000a1', requestType: 'extra_credit_hours', label: 'Refund — Extra credit hours request', reference: 'REQ-1042' } },
  { kind: 'payment', amountMinor: 50000, occurredAt: '2026-09-09T11:30:00+03:00',
    related: { type: 'payment', sourceModel: 'ExitExamPayment', sourceId: '64a8900000000000000000a2', requestType: 'exit_exam', label: 'Payment — Exit exam fee', reference: 'PAY-2207' } },
  { kind: 'refund', amountMinor: 25000, occurredAt: '2026-09-16T14:05:00+03:00',
    related: { type: 'request', sourceModel: 'SlotChangeRequest', sourceId: '64a8900000000000000000a3', requestType: 'slot_change', label: 'Refund — Slot change request', reference: 'REQ-1077' } },
  { kind: 'payment', amountMinor: 30000, occurredAt: '2026-09-23T10:00:00+03:00',
    related: { type: 'payment', sourceModel: 'TranscriptPayment', sourceId: '64a8900000000000000000a4', label: 'Payment — Official transcript fee', reference: 'PAY-2291' } },
  { kind: 'refund', amountMinor: 75000, occurredAt: '2026-10-01T16:40:00+03:00',
    related: { type: 'request', sourceModel: 'MandatoryCourseRemovalRequest', sourceId: '64a8900000000000000000a5', requestType: 'mandatory_course_removal', label: 'Refund — Mandatory-course removal request', reference: 'REQ-1103' } },
];

async function seedWallet() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Demo wallet transactions cannot be seeded in production.');
  }
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required.');

  await mongoose.connect(process.env.MONGODB_URI);

  try {
    const student = await User.findOne({ email: DEMO_STUDENT_EMAIL, role: 'advising_student' }).select('_id');
    if (!student) {
      console.log(`${DEMO_STUDENT_EMAIL} was not found; run the seed command first.`);
      return;
    }

    let createdCount = 0;
    for (const entry of demoEntries) {
      const { created } = await postWalletTransaction({
        studentId: student._id, kind: entry.kind, direction: entry.kind === 'refund' ? 'credit' : 'debit',
        amountMinor: entry.amountMinor, related: entry.related, occurredAt: new Date(entry.occurredAt),
      });
      if (created) createdCount += 1;
    }

    const wallet = await getWalletSummary(student._id);
    console.log(`Posted ${createdCount} demo wallet transaction(s); existing entries were preserved. Balance: ${wallet.currency} ${Math.trunc(wallet.balanceMinor / 100)}.${String(wallet.balanceMinor % 100).padStart(2, '0')}.`);
  } finally {
    await mongoose.disconnect();
  }
}

seedWallet().catch((error) => {
  console.error('Unable to seed demo wallet transactions:', error.message);
  process.exitCode = 1;
});
