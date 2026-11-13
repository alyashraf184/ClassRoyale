import useNavigationState from '../hooks/useNavigationState.js';
import { useEffect, useState } from 'react';
import LoadingState from '../components/LoadingState.jsx';

function formatDate(value) {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not recorded' : date.toLocaleString();
}

function reasonLabel(reasonType) {
  return ({
    not_offered: 'Course not offered in any upcoming term',
    no_valid_placement: 'No valid placement remains',
    other: 'Other reason',
  })[reasonType] || reasonType;
}

function statusLabel(status) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function statusClass(status) {
  if (status === 'pending') return 'staff-status staff-status-attention';
  if (status === 'approved') return 'staff-status staff-status-positive';
  if (status === 'rejected' || status === 'withdrawn') return 'staff-status staff-status-neutral';
  return 'staff-status';
}

// Requirement 109: a Coordinator approves or rejects an exit-exam request with a response
// note. No search or filter is required by the sheet, so this list is simple: a status
// filter only. Requirements 110-113 add search and filter for submitted graduation plans.
export default function ExitExamRequestsPage({ onSessionExpired }) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [status, setStatus] = useState('');
  const [selectedRequestId, setSelectedRequestId] = useNavigationState('');
  const [requestDetails, setRequestDetails] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState('');
  const [detailsRefresh, setDetailsRefresh] = useState(0);
  const [responseNote, setResponseNote] = useState('');
  const [decisionError, setDecisionError] = useState('');
  const [decisionMessage, setDecisionMessage] = useState('');
  const [decisionSaving, setDecisionSaving] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadRequests() {
      setLoading(true);
      setError('');
      try {
        const query = status ? `?status=${encodeURIComponent(status)}` : '';
        const response = await fetch(`/api/exit-exam-requests${query}`, { credentials: 'include' });
        const result = await response.json();
        if (response.status === 401) { onSessionExpired(); return; }
        if (!response.ok) throw new Error(result.error || 'Unable to load exit-exam requests.');
        if (active) setRequests(result.requests);
      } catch (failure) {
        if (active) setError(failure.message || 'Unable to load exit-exam requests.');
      } finally {
        if (active) setLoading(false);
      }
    }
    loadRequests();
    return () => { active = false; };
  }, [refresh, status, onSessionExpired]);

  useEffect(() => {
    if (!selectedRequestId) return undefined;
    let active = true;
    async function loadDetails() {
      setDetailsLoading(true);
      setDetailsError('');
      setRequestDetails(null);
      setResponseNote('');
      setDecisionError('');
      setDecisionMessage('');
      try {
        const response = await fetch(`/api/exit-exam-requests/${encodeURIComponent(selectedRequestId)}`, { credentials: 'include' });
        const result = await response.json();
        if (response.status === 401) { onSessionExpired(); return; }
        if (!response.ok) throw new Error(result.error || 'Unable to load request details.');
        if (active) setRequestDetails(result.request);
      } catch (failure) {
        if (active) setDetailsError(failure.message || 'Unable to load exit-exam request details.');
      } finally {
        if (active) setDetailsLoading(false);
      }
    }
    loadDetails();
    return () => { active = false; };
  }, [selectedRequestId, detailsRefresh, onSessionExpired]);

  async function decideRequest(decision) {
    setDecisionSaving(true);
    setDecisionError('');
    setDecisionMessage('');
    try {
      const response = await fetch(`/api/exit-exam-requests/${encodeURIComponent(selectedRequestId)}/decision`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, responseNote }),
      });
      const result = await response.json();
      if (response.status === 401) { onSessionExpired(); return; }
      if (!response.ok) throw new Error(result.error || 'Unable to save the decision.');
      setRequestDetails((current) => ({
        ...current,
        status: result.request.status,
        responseNote: responseNote.trim(),
        decidedByName: result.request.decidedByName,
        decidedAt: result.request.decidedAt,
      }));
      setDecisionMessage(result.request.status === 'approved'
        ? 'Request approved. This course may now be represented by an exit exam in the graduation plan.'
        : "Request rejected. The Advisor must place the course in a valid term before submitting the plan.");
      setRefresh((value) => value + 1);
    } catch (failure) {
      setDecisionError(failure.message || 'Unable to save the request decision.');
    } finally {
      setDecisionSaving(false);
    }
  }

  if (selectedRequestId) {
    return (
      <section className="mandatory-removal-requests" aria-labelledby="exit-exam-detail-title">
        <div className="admin-panel-heading">
          <div>
            <p className="eyebrow">COORDINATOR REVIEW</p>
            <h2 id="exit-exam-detail-title">Exit-exam request details</h2>
          </div>
          <div className="advising-directory-actions">
            <button className="text-button" type="button" onClick={() => setSelectedRequestId('')}>Back to results</button>
            <button className="text-button" type="button" disabled={detailsLoading} onClick={() => setDetailsRefresh((value) => value + 1)}>Refresh details</button>
          </div>
        </div>
        {detailsLoading && <LoadingState label="Loading exit-exam request details" />}
        {detailsError && <div className="form-error" role="alert">
          <p>{detailsError}</p>
          <button className="text-button" type="button" onClick={() => setDetailsRefresh((value) => value + 1)}>Try again</button>
        </div>}
        {decisionError && <p className="form-error" role="alert">{decisionError}</p>}
        {decisionMessage && <p role="status">{decisionMessage}</p>}
        {requestDetails && <dl className="mandatory-removal-detail-grid">
          <div><dt>Student</dt><dd>{requestDetails.student.fullName}</dd></div>
          <div><dt>Student ID</dt><dd>{requestDetails.student.studentId || 'Not provided'}</dd></div>
          <div><dt>Course</dt><dd>{requestDetails.course.code} · {requestDetails.course.name}</dd></div>
          <div><dt>Advisor</dt><dd>{requestDetails.requestedBy.fullName}</dd></div>
          <div><dt>Advisor GUC email</dt><dd>{requestDetails.requestedBy.email}</dd></div>
          <div><dt>Reason category</dt><dd>{reasonLabel(requestDetails.reasonType)}</dd></div>
          <div><dt>Submitted</dt><dd>{formatDate(requestDetails.submittedAt)}</dd></div>
          <div><dt>Status</dt><dd><span className={statusClass(requestDetails.status)}>{statusLabel(requestDetails.status)}</span></dd></div>
          <div className="mandatory-removal-detail-wide"><dt>Advisor's explanation</dt><dd>{requestDetails.explanation}</dd></div>
          {requestDetails.responseNote && <div className="mandatory-removal-detail-wide"><dt>Coordinator response</dt><dd>{requestDetails.responseNote}</dd></div>}
          {requestDetails.decidedByName && <div><dt>Decided by</dt><dd>{requestDetails.decidedByName}</dd></div>}
          {requestDetails.decidedAt && <div><dt>Decision date</dt><dd>{formatDate(requestDetails.decidedAt)}</dd></div>}
        </dl>}
        {requestDetails?.status === 'pending' && <section className="mandatory-removal-decision" aria-label="Decide exit-exam request">
          <label htmlFor="exit-exam-response-note">Coordinator response note
            <textarea
              id="exit-exam-response-note"
              minLength={5}
              maxLength={500}
              value={responseNote}
              onChange={(event) => setResponseNote(event.target.value)}
              required
            />
          </label>
          <div className="mandatory-removal-decision-actions">
            <button className="text-button" type="button" disabled={decisionSaving || responseNote.trim().length < 5} onClick={() => decideRequest('approve')}>
              {decisionSaving ? 'Saving…' : 'Approve request'}
            </button>
            <button className="text-button" type="button" disabled={decisionSaving || responseNote.trim().length < 5} onClick={() => decideRequest('reject')}>
              {decisionSaving ? 'Saving…' : 'Reject request'}
            </button>
          </div>
          {!decisionSaving && responseNote.trim().length < 5 && (
            <p className="mandatory-removal-decision-hint">Write a response note of at least 5 characters to enable a decision ({responseNote.trim().length}/5).</p>
          )}
        </section>}
      </section>
    );
  }

  return (
    <section className="mandatory-removal-requests" aria-labelledby="exit-exam-requests-title">
      <div className="admin-panel-heading">
        <div>
          <p className="eyebrow">COORDINATOR REVIEW</p>
          <h2 id="exit-exam-requests-title">Exit-exam requests</h2>
        </div>
        <button className="text-button" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh</button>
      </div>
      <p className="workflow-dashboard-intro">Approval lets the course be represented by an exit exam in the graduation plan. Rejection requires the Advisor to place the course in a valid term before submitting the plan.</p>
      <form className="mandatory-removal-search" onSubmit={(event) => event.preventDefault()}>
        <label htmlFor="exit-exam-status">Status
          <select id="exit-exam-status" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">All statuses</option>
            {['pending', 'approved', 'rejected', 'withdrawn'].map((value) => <option key={value} value={value}>{statusLabel(value)}</option>)}
          </select>
        </label>
      </form>
      {loading && <LoadingState label="Loading exit-exam requests" />}
      {error && <div className="form-error" role="alert">
        <p>{error}</p>
        <button className="text-button" type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</button>
      </div>}
      {!loading && !error && !requests.length && <p className="admin-empty">No exit-exam requests {status ? `with status “${statusLabel(status)}”` : 'have been submitted'}.</p>}
      {!loading && !error && requests.length > 0 && <>
        <p className="mandatory-totals" role="status">{requests.length} {requests.length === 1 ? 'request' : 'requests'} found</p>
        <div className="admin-table-wrap">
          <table className="admin-table workflow-dashboard-table">
            <caption className="visually-hidden">Exit-exam requests, pending first</caption>
            <thead><tr>
              <th scope="col">Student</th>
              <th scope="col">Course</th>
              <th scope="col">Requested by</th>
              <th scope="col">Reason category</th>
              <th scope="col">Submitted</th>
              <th scope="col">Status</th>
              <th scope="col">Details</th>
            </tr></thead>
            <tbody>{requests.map((request) => <tr key={request.id}>
              <th scope="row">{request.studentName}<span className="student-directory-subtext">{request.studentId || 'Student ID not provided'}</span></th>
              <td>{request.courseCode}<span className="student-directory-subtext">{request.courseName}</span></td>
              <td>{request.requestedBy.fullName}</td>
              <td>{reasonLabel(request.reasonType)}</td>
              <td>{formatDate(request.submittedAt)}</td>
              <td><span className={statusClass(request.status)}>{statusLabel(request.status)}</span></td>
              <td><button className="text-button" type="button" aria-label={`Open ${request.courseCode} request for ${request.studentName}`} onClick={() => setSelectedRequestId(request.id)}>Open details</button></td>
            </tr>)}</tbody>
          </table>
        </div>
      </>}
    </section>
  );
}
