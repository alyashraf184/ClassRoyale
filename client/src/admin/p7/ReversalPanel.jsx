import { useState } from 'react';
import Button from '../../components/Button.jsx';

// Keep in step with MAX_REVERSAL_REASON_LENGTH in server/src/models/ExtraHoursReversal.js.
const MAX_REASON_LENGTH = 500;

function formatDate(value) {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not recorded' : date.toLocaleString();
}

function formatAmount(amount) {
  if (!amount || !Number.isSafeInteger(amount.minor)) return 'Not recorded';
  return `${amount.currency} ${Math.trunc(amount.minor / 100).toLocaleString()}.${String(amount.minor % 100).padStart(2, '0')}`;
}

const courseList = (courses) => courses.map((course) => course.code || course.id).join(', ');

// Requirement 102 (Person 7): refund a paid extra-hours charge to the student's wallet, or
// cancel an unpaid deferred charge (no wallet credit), from the record's details view. The
// server cancels the request, revokes its extra hours and unapplied schedule additions and
// keeps the reversal history shown below.
export function ReversalAction({ record, onReversed, onSessionExpired }) {
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const reversal = record.reversal;
  if (!reversal) return null;
  if (!reversal.eligible) {
    return <p className="admin-empty">{reversal.reason || 'This charge cannot be refunded or cancelled.'}</p>;
  }

  const isRefund = reversal.kind === 'refund';
  const actionLabel = isRefund ? 'Refund to wallet' : 'Cancel deferred charge';
  const trimmed = reason.trim();

  async function submit() {
    setSaving(true);
    setError('');
    try {
      const response = await fetch(`/api/extra-hours-financial-records/${encodeURIComponent(record.recordId)}/reversal`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: trimmed }),
      });
      if (response.status === 401) { onSessionExpired(); return; }
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Unable to cancel this charge.');
      setReason('');
      setConfirming(false);
      onReversed(result.record, result.message);
    } catch (failure) {
      setError(failure.message || 'Unable to cancel this charge.');
      setConfirming(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mandatory-removal-decision" aria-label={actionLabel}>
      <p>
        {isRefund
          ? `Cancelling this request refunds ${formatAmount(record.amount)} to the student's wallet.`
          : 'Cancelling this request removes the charge from the student\'s next installment. The wallet is not credited.'}
        {' '}The request's extra hours are revoked and its courses are removed from the student's open schedule draft.
        This cannot be undone.
      </p>
      <label htmlFor="financial-record-reversal-reason">Reason for cancelling
        <textarea
          id="financial-record-reversal-reason"
          maxLength={MAX_REASON_LENGTH}
          value={reason}
          disabled={saving}
          onChange={(event) => { setReason(event.target.value); setConfirming(false); }}
          required
        />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="mandatory-removal-decision-actions">
        {!confirming && <Button variant="danger" type="button" disabled={!trimmed || saving} onClick={() => setConfirming(true)}>{actionLabel}</Button>}
        {confirming && <>
          <Button variant="danger" type="button" disabled={saving} onClick={submit}>{saving ? 'Saving…' : `Confirm: ${actionLabel.toLowerCase()}`}</Button>
          <Button variant="quiet" type="button" disabled={saving} onClick={() => setConfirming(false)}>Keep the charge</Button>
        </>}
      </div>
    </section>
  );
}

export function ReversalHistory({ entries }) {
  if (!entries?.length) return <p className="admin-empty">No refunds or cancellations have been recorded for this charge.</p>;
  return entries.map((entry) => (
    <dl className="mandatory-removal-detail-grid" key={entry.id}>
      <div><dt>Action</dt><dd>{entry.kind === 'refund' ? 'Refunded to wallet' : 'Deferred charge cancelled'}</dd></div>
      <div><dt>Date</dt><dd>{formatDate(entry.createdAt)}</dd></div>
      <div><dt>Amount</dt><dd>{formatAmount(entry.amount)}</dd></div>
      <div><dt>Wallet credited</dt><dd>{entry.walletCredited ? `Yes${entry.refundReference ? ` (${entry.refundReference})` : ''}` : 'No'}</dd></div>
      <div><dt>Status</dt><dd>{entry.previousStatus} → {entry.newStatus}</dd></div>
      <div><dt>By</dt><dd>{entry.performedBy.name || 'Unknown'}{entry.performedBy.email ? ` (${entry.performedBy.email})` : ''}, {entry.performedBy.role}</dd></div>
      <div><dt>Extra hours revoked</dt><dd>{entry.revokedCreditHours}</dd></div>
      <div><dt>Removed from schedule</dt><dd>{entry.removedCourses.length ? courseList(entry.removedCourses) : 'None'}</dd></div>
      {entry.keptCourses.length > 0 && <div className="mandatory-removal-detail-wide"><dt>Kept on schedule</dt><dd>
        {entry.keptCourses.map((course) => `${course.code || course.id}: ${course.note}`).join(' ')}
      </dd></div>}
      <div className="mandatory-removal-detail-wide"><dt>Reason</dt><dd>{entry.reason}</dd></div>
    </dl>
  ));
}
