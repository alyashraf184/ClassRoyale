import { useEffect, useState } from 'react';
import LoadingState from '../components/LoadingState.jsx';
import '../slotChangeRequests.css';

export default function SlotChangeReviewPanel({ studentId, onBack, onSessionExpired }) {
  const [data, setData] = useState(null);
  const [notes, setNotes] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function load(signal) {
    setLoading(true);
    try {
      const response = await fetch(`/api/slot-change-requests/students/${encodeURIComponent(studentId)}`, { credentials: 'include', signal });
      if (response.status === 401) { onSessionExpired(); return; }
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to load requests.');
      if (!signal?.aborted) setData(result);
    } catch (failure) { if (!signal?.aborted) setError(failure.message); }
    finally { if (!signal?.aborted) setLoading(false); }
  }

  useEffect(() => {
    const controller = new AbortController();
    setData(null); setNotes({}); setError(''); setMessage('');
    void load(controller.signal);
    return () => controller.abort();
  }, [studentId]);

  async function decide(request, status) {
    setSaving(true); setError(''); setMessage('');
    try {
      const response = await fetch(`/api/slot-change-requests/${encodeURIComponent(request._id)}/decision`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, revision: request.updatedAt, responseNote: notes[request._id] || '' }),
      });
      if (response.status === 401) { onSessionExpired(); return; }
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 409 || response.status === 403) await load();
        throw new Error(result.error || 'Unable to save decision.');
      }
      setMessage(result.message);
      await load();
    } catch (failure) { setError(failure.message); }
    finally { setSaving(false); }
  }

  return <section className="slot-change-page" aria-label="Review slot-change requests">
    <div className="page-heading-row"><h2>Slot-change requests</h2>
      <button className="text-button" type="button" disabled={saving} onClick={onBack}>Back to student details</button>
    </div>
    <p>Review the student's request. Approval records your decision; use the weekly schedule editor to apply any slot changes.</p>
    {error && <p className="slot-change-review-error" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    <button className="text-button" type="button" disabled={saving || loading} onClick={() => { setError(''); void load(); }}>Refresh requests</button>
    {loading ? <LoadingState label="Loading slot-change requests" /> : data && <>
      {!data.canReview && <p>Only the assigned Advisor or a Coordinator can decide requests for an active advising student.</p>}
      {data.requests.length ? data.requests.map((request) => <article className="slot-change-review-card" key={request._id}>
        <h3>{request.term?.name || 'Unknown term'} — {request.status}</h3>
        <p>Submitted {new Date(request.createdAt).toLocaleString()}</p>
        <p className="slot-change-note"><strong>Student reason:</strong> {request.reason || 'No reason provided.'}</p>
        {request.reviewedAt && <p>Reviewed {new Date(request.reviewedAt).toLocaleString()}{request.reviewedBy?.fullName ? ` by ${request.reviewedBy.fullName}` : ''}</p>}
        {request.responseNote && <p className="slot-change-note"><strong>Response:</strong> {request.responseNote}</p>}
        {request.status === 'pending' && data.canReview && <>
          <label htmlFor={`response-${request._id}`}>Response note (optional)</label>
          <textarea id={`response-${request._id}`} maxLength={1000} disabled={saving} value={notes[request._id] || ''}
            onChange={(event) => setNotes((current) => ({ ...current, [request._id]: event.target.value }))} />
          <div className="slot-change-review-actions">
            <button className="slot-change-review-button" type="button" disabled={saving} onClick={() => decide(request, 'approved')}>Approve request</button>
            <button className="slot-change-review-button slot-change-review-reject" type="button" disabled={saving} onClick={() => decide(request, 'rejected')}>Reject request</button>
          </div>
        </>}
      </article>) : <p>No slot-change requests submitted by this student.</p>}
    </>}
  </section>;
}
