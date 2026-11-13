import { useEffect, useState } from 'react';
import '../advising/advising.css';
import './academic.css';
import LoadingState from '../components/LoadingState.jsx';

const REASON_LABELS = {
  not_offered: 'The course is not offered in any upcoming term',
  no_valid_placement: 'No valid placement remains before graduation',
  other: 'Other reason',
};
const STATUS_LABELS = { pending: 'Pending Coordinator review', approved: 'Approved', rejected: 'Rejected', withdrawn: 'Withdrawn' };

function statusClass(status) {
  if (status === 'pending') return 'staff-status staff-status-attention';
  if (status === 'approved') return 'staff-status staff-status-positive';
  if (status === 'rejected' || status === 'withdrawn') return 'staff-status staff-status-neutral';
  return 'staff-status';
}

function formatDate(value) {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not recorded' : date.toLocaleString();
}

// Requirement 115: an Advising Student views the status and Coordinator response for every
// exit-exam request submitted for them, newest first.
export default function StudentExitExamStatusPage({ onBack, onSessionExpired }) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError('');
      try {
        const response = await fetch('/api/exit-exam-requests/me', { credentials: 'include', signal: controller.signal });
        if (response.status === 401) { onSessionExpired(); return; }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Unable to load your exit-exam requests.');
        if (!controller.signal.aborted) setRequests(result.requests);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [refresh, onSessionExpired]);

  return (
    <section className="advising-students-page academic-history-page" aria-labelledby="student-exit-exam-title">
      <div className="advising-directory-heading">
        <div>
          <p className="eyebrow">EXIT-EXAM REQUESTS</p>
          <h1 id="student-exit-exam-title">My exit-exam requests</h1>
        </div>
        <div className="advising-directory-actions">
          <button className="text-button" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh</button>
          {onBack && <button className="text-button" type="button" onClick={onBack}>Back</button>}
        </div>
      </div>
      {loading ? <LoadingState label="Loading your exit-exam requests" /> : error ? <div role="alert" className="advising-directory-error">
        <p>{error}</p><button className="text-button" type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</button>
      </div> : requests.length ? (
        <div className="advising-directory-table-wrap" role="region" aria-label="Exit-exam requests" tabIndex={0}>
          <table className="advising-directory-table">
            <caption className="advising-directory-caption">Exit-exam requests submitted on your behalf, newest first</caption>
            <thead><tr>{['Course', 'Reason', 'Submitted', 'Status', 'Coordinator response'].map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
            <tbody>
              {requests.map((request) => (
                <tr key={request.id}>
                  <th scope="row">{request.courseCode}<span className="student-directory-subtext">{request.courseName}</span></th>
                  <td>{REASON_LABELS[request.reasonType] || request.reasonType}</td>
                  <td>{formatDate(request.submittedAt)}</td>
                  <td><span className={statusClass(request.status)}>{STATUS_LABELS[request.status] || request.status}</span></td>
                  <td>
                    {request.responseNote ? (
                      <>
                        {request.responseNote}
                        {request.decidedByName && <span className="student-directory-subtext">{request.decidedByName} · {formatDate(request.decidedAt)}</span>}
                      </>
                    ) : 'Awaiting a decision'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="admin-empty">No exit-exam requests have been submitted on your behalf.</p>
      )}
    </section>
  );
}
