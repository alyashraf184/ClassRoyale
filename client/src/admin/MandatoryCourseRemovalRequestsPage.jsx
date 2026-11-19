import useNavigationState from '../hooks/useNavigationState.js';
import { useEffect, useState } from 'react';
import LoadingState from '../components/LoadingState.jsx';

function formatDate(value) {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not recorded' : date.toLocaleString(undefined, { timeZone: 'UTC', timeZoneName: 'short' });
}

function reasonLabel(reasonType) {
  return ({
    first_makeup: 'First makeup exam',
    second_makeup: 'Second makeup exam',
    completed_hours: 'More than 157 completed hours',
    restricted_course_pair: 'Restricted course pair',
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

const EMPTY_FILTERS = { advisorId: '', status: '', from: '', to: '' };
const REQUEST_STATUSES = ['pending', 'approved', 'rejected', 'withdrawn'];

export default function MandatoryCourseRemovalRequestsPage({ onSessionExpired }) {
  const [requests, setRequests] = useState([]);
  const [advisors, setAdvisors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [filterInputs, setFilterInputs] = useState(EMPTY_FILTERS);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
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
        const params = new URLSearchParams();
        if (search) params.set('search', search);
        for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
        const queryString = params.toString();
        const query = queryString ? `?${queryString}` : '';
        const response = await fetch(`/api/mandatory-course-removal-requests${query}`, { credentials: 'include' });
        const result = await response.json();
        if (response.status === 401) {
          onSessionExpired();
          return;
        }
        if (!response.ok) throw new Error(result.error || 'Unable to load removal requests.');
        if (active) {
          setRequests(result.requests);
          setAdvisors(result.advisors);
        }
      } catch (failure) {
        if (active) setError(failure.message || 'Unable to load mandatory-course removal requests.');
      } finally {
        if (active) setLoading(false);
      }
    }
    loadRequests();
    return () => { active = false; };
  }, [refresh, search, filters, onSessionExpired]);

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
        const response = await fetch(`/api/mandatory-course-removal-requests/${encodeURIComponent(selectedRequestId)}`, {
          credentials: 'include',
        });
        const result = await response.json();
        if (response.status === 401) {
          onSessionExpired();
          return;
        }
        if (!response.ok) throw new Error(result.error || 'Unable to load request details.');
        if (active) setRequestDetails(result.request);
      } catch (failure) {
        if (active) setDetailsError(failure.message || 'Unable to load mandatory-course removal request details.');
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
      const response = await fetch(`/api/mandatory-course-removal-requests/${encodeURIComponent(selectedRequestId)}/decision`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, responseNote }),
      });
      const result = await response.json();
      if (response.status === 401) {
        onSessionExpired();
        return;
      }
      if (!response.ok) throw new Error(result.error || 'Unable to save the decision.');
      setRequestDetails((current) => ({
        ...current,
        status: result.request.status,
        responseNote: responseNote.trim(),
        decidedByName: result.request.decidedByName,
        decidedAt: result.request.decidedAt,
      }));
      setDecisionMessage(result.request.status === 'approved'
        ? `Request approved. The course was removed from ${result.request.updatedDraftCount} open ${result.request.updatedDraftCount === 1 ? 'draft' : 'drafts'}.`
        : 'Request rejected. The course remains mandatory.');
      setRefresh((value) => value + 1);
    } catch (failure) {
      setDecisionError(failure.message || 'Unable to save the request decision.');
    } finally {
      setDecisionSaving(false);
    }
  }

  const hasActiveFilters = Boolean(search || Object.values(filters).some(Boolean));

  if (selectedRequestId) {
    return (
      <section className="mandatory-removal-requests" aria-labelledby="mandatory-removal-detail-title">
        <div className="admin-panel-heading">
          <div>
            <p className="eyebrow">COORDINATOR REVIEW</p>
            <h2 id="mandatory-removal-detail-title">Removal request details</h2>
          </div>
          <div className="advising-directory-actions">
            <button className="text-button" type="button" disabled={decisionSaving} onClick={() => setSelectedRequestId('')}>Back to results</button>
            <button className="text-button" type="button" disabled={detailsLoading} onClick={() => setDetailsRefresh((value) => value + 1)}>Refresh details</button>
          </div>
        </div>
        {detailsLoading && <LoadingState label="Loading removal request details" />}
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
          <div className="mandatory-removal-detail-wide"><dt>Advisor's reason</dt><dd>{requestDetails.reason}</dd></div>
          {requestDetails.responseNote && <div className="mandatory-removal-detail-wide"><dt>Coordinator response</dt><dd>{requestDetails.responseNote}</dd></div>}
          {requestDetails.decidedByName && <div><dt>Decided by</dt><dd>{requestDetails.decidedByName}</dd></div>}
          {requestDetails.decidedAt && <div><dt>Decision date</dt><dd>{formatDate(requestDetails.decidedAt)}</dd></div>}
        </dl>}
        {requestDetails?.status === 'pending' && <section className="mandatory-removal-decision" aria-label="Decide removal request">
          <label htmlFor="mandatory-removal-response-note">Coordinator response note
            <textarea
              id="mandatory-removal-response-note"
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
        </section>}
      </section>
    );
  }

  return (
    <section className="mandatory-removal-requests" aria-labelledby="mandatory-removal-requests-title">
      <div className="admin-panel-heading">
        <div>
          <p className="eyebrow">COORDINATOR REVIEW</p>
          <h2 id="mandatory-removal-requests-title">Mandatory-course removal requests</h2>
        </div>
        <button className="text-button" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh</button>
      </div>
      <p className="workflow-dashboard-intro">Search by student ID, course code, Advisor name or Advisor GUC email. Filter by Advisor, status or inclusive submission-date range. Pending requests have not changed the student's mandatory courses.</p>
      <form className="mandatory-removal-search" onSubmit={(event) => {
        event.preventDefault();
        setSearch(searchInput.trim());
        setFilters(filterInputs);
      }}>
        <label htmlFor="mandatory-removal-search">Search requests
          <input
            id="mandatory-removal-search"
            type="search"
            maxLength={254}
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
          />
        </label>
        <label htmlFor="mandatory-removal-advisor">Advisor
          <select id="mandatory-removal-advisor" value={filterInputs.advisorId} onChange={(event) => setFilterInputs((current) => ({ ...current, advisorId: event.target.value }))}>
            <option value="">All Advisors</option>
            {advisors.map((advisor) => <option key={advisor.id} value={advisor.id}>{advisor.fullName}</option>)}
          </select>
        </label>
        <label htmlFor="mandatory-removal-status">Status
          <select id="mandatory-removal-status" value={filterInputs.status} onChange={(event) => setFilterInputs((current) => ({ ...current, status: event.target.value }))}>
            <option value="">All statuses</option>
            {REQUEST_STATUSES.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}
          </select>
        </label>
        <label htmlFor="mandatory-removal-from">Submitted from (UTC)
          <input id="mandatory-removal-from" type="date" value={filterInputs.from} onChange={(event) => setFilterInputs((current) => ({ ...current, from: event.target.value }))} />
        </label>
        <label htmlFor="mandatory-removal-to">Submitted through (UTC)
          <input id="mandatory-removal-to" type="date" value={filterInputs.to} onChange={(event) => setFilterInputs((current) => ({ ...current, to: event.target.value }))} />
        </label>
        <button className="text-button" type="submit" disabled={loading}>Apply</button>
        {hasActiveFilters && <button className="text-button" type="button" disabled={loading} onClick={() => {
          setSearchInput('');
          setSearch('');
          setFilterInputs(EMPTY_FILTERS);
          setFilters(EMPTY_FILTERS);
        }}>Clear filters</button>}
      </form>
      {loading && <LoadingState label="Loading mandatory-course removal requests" />}
      {error && <div className="form-error" role="alert">
        <p>{error}</p>
        <button className="text-button" type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</button>
      </div>}
      {!loading && !error && !requests.length && <p className="admin-empty">{hasActiveFilters ? 'No requests match your search and filters.' : 'No mandatory-course removal requests have been submitted.'}</p>}
      {!loading && !error && requests.length > 0 && <>
        <p className="mandatory-totals" role="status">{requests.length} {requests.length === 1 ? 'request' : 'requests'} found{search ? ` for “${search}”` : ''}</p>
        <div className="admin-table-wrap">
          <table className="admin-table workflow-dashboard-table">
            <caption className="visually-hidden">Mandatory-course removal requests, newest first</caption>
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
              <td><button className="text-button" type="button" aria-label={`Open ${request.courseCode} request for ${request.studentName}`} onClick={() => {
                setRequestDetails(null);
                setDetailsLoading(true);
                setSelectedRequestId(request.id);
              }}>Open details</button></td>
            </tr>)}</tbody>
          </table>
        </div>
      </>}
    </section>
  );
}
