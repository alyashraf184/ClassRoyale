import { useEffect, useState } from 'react';
import LoadingState from '../components/LoadingState.jsx';

function formatDate(value) {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not recorded' : date.toLocaleString();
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

export default function MandatoryCourseRemovalRequestsPage({ onSessionExpired }) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    let active = true;
    async function loadRequests() {
      setLoading(true);
      setError('');
      try {
        const query = search ? `?${new URLSearchParams({ search })}` : '';
        const response = await fetch(`/api/mandatory-course-removal-requests${query}`, { credentials: 'include' });
        const result = await response.json();
        if (response.status === 401) {
          onSessionExpired();
          return;
        }
        if (!response.ok) throw new Error(result.error || 'Unable to load removal requests.');
        if (active) setRequests(result.requests);
      } catch (failure) {
        if (active) setError(failure.message || 'Unable to load mandatory-course removal requests.');
      } finally {
        if (active) setLoading(false);
      }
    }
    loadRequests();
    return () => { active = false; };
  }, [refresh, search, onSessionExpired]);

  return (
    <section className="mandatory-removal-requests" aria-labelledby="mandatory-removal-requests-title">
      <div className="admin-panel-heading">
        <div>
          <p className="eyebrow">COORDINATOR REVIEW</p>
          <h2 id="mandatory-removal-requests-title">Mandatory-course removal requests</h2>
        </div>
        <button className="text-button" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh</button>
      </div>
      <p className="workflow-dashboard-intro">Search by student ID, course code, Advisor name or Advisor GUC email. Pending requests have not changed the student's mandatory courses.</p>
      <form className="mandatory-removal-search" onSubmit={(event) => {
        event.preventDefault();
        setSearch(searchInput.trim());
      }}>
        <label htmlFor="mandatory-removal-search">Search requests</label>
        <input
          id="mandatory-removal-search"
          type="search"
          maxLength={254}
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
        />
        <button className="text-button" type="submit" disabled={loading}>Search</button>
        {search && <button className="text-button" type="button" disabled={loading} onClick={() => {
          setSearchInput('');
          setSearch('');
        }}>Clear search</button>}
      </form>
      {loading && <LoadingState label="Loading mandatory-course removal requests" />}
      {error && <div className="form-error" role="alert">
        <p>{error}</p>
        <button className="text-button" type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</button>
      </div>}
      {!loading && !error && !requests.length && <p className="admin-empty">{search ? 'No requests match this search.' : 'No mandatory-course removal requests have been submitted.'}</p>}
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
            </tr></thead>
            <tbody>{requests.map((request) => <tr key={request.id}>
              <th scope="row">{request.studentName}<span className="student-directory-subtext">{request.studentId || 'Student ID not provided'}</span></th>
              <td>{request.courseCode}<span className="student-directory-subtext">{request.courseName}</span></td>
              <td>{request.requestedBy.fullName}</td>
              <td>{reasonLabel(request.reasonType)}</td>
              <td>{formatDate(request.submittedAt)}</td>
              <td><span className={statusClass(request.status)}>{statusLabel(request.status)}</span></td>
            </tr>)}</tbody>
          </table>
        </div>
      </>}
    </section>
  );
}
