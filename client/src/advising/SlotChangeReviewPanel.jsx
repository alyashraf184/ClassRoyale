import StaffSlotChangePage from '../slotchange/StaffSlotChangePage.jsx';

// One advising student's slot-change requests, opened from their record. It is the same inbox
// and review view as the Slot changes page, narrowed to this student.
export default function SlotChangeReviewPanel({ studentId, onBack, onSessionExpired }) {
  return <StaffSlotChangePage studentId={studentId} onBack={onBack} backLabel="Back to student details" onSessionExpired={onSessionExpired} />;
}
