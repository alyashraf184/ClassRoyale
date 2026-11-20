import Button from './components/Button.jsx';
import { useEffect, useState } from 'react';
import './slotChangeRequests.css';
import LoadingState from './components/LoadingState.jsx';

export default function SlotChangeRequestPage({ onBack, onSessionExpired }) {
  const [term, setTerm] = useState(null);
  const [requests, setRequests] = useState([]);
  const [termId, setTermId] = useState('');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const requestsResponse = await fetch('/api/slot-change-requests', { credentials: 'include' });
      if (requestsResponse.status === 401) {
      onSessionExpired();
      return;
      }
      const requestsResult = await requestsResponse.json();
      if (!requestsResponse.ok) throw new Error(requestsResult.error || 'Unable to load requests.');
      setTerm(requestsResult.term);
      setRequests(requestsResult.requests);
      setTermId(requestsResult.term?._id || requestsResult.term?.id || '');
    } catch (failure) {
      setError(failure.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const response = await fetch('/api/slot-change-requests', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ termId, reason }),
      });
      const result = await response.json();
      if (response.status === 401) { onSessionExpired(); return; }
      if (!response.ok) throw new Error(result.error || 'Unable to submit the request.');
      setReason('');
      await load();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  }

  async function withdraw(id) {
    setSaving(true);
    setError('');
    try {
      const response = await fetch(`/api/slot-change-requests/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const result = await response.json();
      if (response.status === 401) { onSessionExpired(); return; }
      if (!response.ok) throw new Error(result.error || 'Unable to withdraw the request.');
      await load();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  }

  const pendingForTerm = requests.some((request) => request.status === 'pending' && String(request.term?._id) === String(termId));

  return (
    <section className="advising-students-page slot-change-page">
      <div className="page-heading-row">
        <div><h1>Slot-change requests</h1></div>
        <Button variant="quiet" type="button" onClick={onBack}>Back to overview</Button>
      </div>
      <p>Submit a request for your assigned Advisor to review. You can withdraw it while it is pending.</p>
      {loading ? <LoadingState label="Loading slot-change requests" /> : error ? <div role="alert"><p>{error}</p><Button type="button" onClick={load}>Try again</Button></div> : <>
        {!term ? <p>No enrolled term is available for slot-change requests.</p> : <form className="slot-change-form" onSubmit={submit}>
          <p className="slot-change-term"><span>Currently enrolled term</span><strong>{term.name}</strong></p>
          <label>Reason (optional)
            <textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={1000} disabled={saving} />
          </label>
          <Button variant="primary" type="submit" disabled={saving || !termId || pendingForTerm}>{pendingForTerm ? 'Request already pending' : saving ? 'Submitting…' : 'Submit slot-change request'}</Button>
        </form>}
        <section className="slot-change-history"><h2>Request history</h2>
        {requests.length ? <ul>{requests.map((request) => <li key={request._id}>
          <strong>{request.term?.name || 'Unknown term'}</strong> — {request.status}
          {request.reviewedAt && <span>Reviewed {new Date(request.reviewedAt).toLocaleString()}</span>}
          {request.responseNote && <p className="slot-change-note"><strong>Response:</strong> {request.responseNote}</p>}
          {request.status === 'pending' && <Button variant="danger-outline" type="button" disabled={saving} onClick={() => withdraw(request._id)}>Withdraw</Button>}
        </li>)}</ul> : <p>No slot-change requests submitted.</p>}</section>
      </>}
    </section>
  );
}
