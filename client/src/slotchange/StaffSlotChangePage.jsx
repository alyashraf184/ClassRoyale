import useNavigationState from '../hooks/useNavigationState.js';
import { responseErrorMessage } from '../utils/apiErrors.js';
import Dropdown from '../components/Dropdown.jsx';
import Button from '../components/Button.jsx';
import { useCallback, useEffect, useState } from 'react';
import '../swaps/swaps.css';
import { meetingsFor } from '../swaps/ScheduleGrid.jsx';
import { semesterLabel } from '../utils/semester.js';

// Requirements 43-47: Advisor and Coordinator view of slot-change requests.
async function call(path, onSessionExpired) {
  const response = await fetch(path, { credentials: 'include' });
  if (response.status === 401) { onSessionExpired(); throw new Error('Your session has expired.'); }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(responseErrorMessage(response, result));
  return result;
}
const slotText = (slot) => (slot ? `Group ${slot.groupNumber}: ${meetingsFor(slot).map((m) => `${m.day} ${m.startTime}–${m.endTime}`).join(', ')}` : '—');
const emptyFilters = { search: '', status: '', course: '', advisor: '', submittedFrom: '', submittedTo: '' };

export default function StaffSlotChangePage({ onBack, onSessionExpired, role, embedded = false }) {
  const [filters, setFilters] = useState(emptyFilters), [applied, setApplied] = useState(emptyFilters), [options, setOptions] = useState(null);
  const [data, setData] = useState(null), [page, setPage] = useState(1), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  const [detail, setDetail] = useNavigationState(null), [compare, setCompare] = useState(null);

  useEffect(() => { call('/api/slot-change-requests/filter-options', onSessionExpired).then(setOptions).catch((failure) => setError(failure.message)); }, [onSessionExpired]);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const params = new URLSearchParams({ page: String(page) });
      Object.entries(applied).forEach(([key, value]) => { if (value) params.set(key, value); });
      setData(await call(`/api/slot-change-requests?${params}`, onSessionExpired));
    } catch (failure) { setError(failure.message); } finally { setLoading(false); }
  }, [applied, page, onSessionExpired]);
  useEffect(() => { void load(); }, [load]);

  async function open(request) {
    setError(''); setCompare(null);
    try {
      const [details, comparison] = await Promise.all([call(`/api/slot-change-requests/${request.id}`, onSessionExpired), call(`/api/slot-change-requests/${request.id}/compare`, onSessionExpired).catch((failure) => ({ error: failure.message }))]);
      setDetail(details); setCompare(comparison);
    } catch (failure) { setError(failure.message); }
  }
  const set = (key) => (event) => setFilters((current) => ({ ...current, [key]: event.target.value }));
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  return <section className="student-schedule-page">
    {/* Inside the coordinator's Requests tabs the page title and back link come from the workspace. */}
    {!embedded && <div className="page-heading-row"><h1>Slot-change requests</h1><Button variant="quiet" type="button" onClick={onBack}>Back to overview</Button></div>}
    <p>{role === 'coordinator' ? 'All advising students.' : 'Your assigned advising students.'}</p>
    <form className="sc-filters" onSubmit={(event) => { event.preventDefault(); setPage(1); setApplied(filters); }}>
      <label>Search student name, ID or course <input type="search" value={filters.search} maxLength={200} onChange={set('search')} /></label>
      <label>Status <Dropdown value={filters.status} onChange={set('status')}><option value="">All</option>{(options?.statuses ?? []).map((status) => <option key={status} value={status}>{status}</option>)}</Dropdown></label>
      <label>Course <Dropdown value={filters.course} onChange={set('course')}><option value="">All</option>{(options?.courses ?? []).map((code) => <option key={code} value={code}>{code}</option>)}</Dropdown></label>
      <label>Advisor <Dropdown value={filters.advisor} onChange={set('advisor')}><option value="">All</option><option value="unassigned">Unassigned</option>{(options?.advisors ?? []).map((advisor) => <option key={String(advisor.id)} value={String(advisor.id)}>{advisor.fullName}</option>)}</Dropdown></label>
      <label>Submitted from <input type="date" value={filters.submittedFrom} onChange={set('submittedFrom')} /></label>
      <label>Submitted to <input type="date" value={filters.submittedTo} onChange={set('submittedTo')} /></label>
      <div className="swap-actions"><Button variant="primary" type="submit">Apply</Button><Button type="button" onClick={() => { setFilters(emptyFilters); setApplied(emptyFilters); setPage(1); }}>Clear</Button></div>
    </form>
    {error && <p role="alert">{error}</p>}
    {loading ? <p className="page-loading-state" role="status">Loading requests…</p> : !data?.requests.length ? <p role="status">No slot-change requests match.</p> : <div className="sc-table-wrap"><table className="sc-table">
      <thead><tr><th>Student</th><th>Course</th><th>Component</th><th>Current slot</th><th>Status</th><th>Submitted</th><th /></tr></thead>
      <tbody>{data.requests.map((request) => <tr key={String(request.id)}>
        <td>{request.student.fullName}<br />{request.student.studentId}</td><td>{request.courseCode}</td><td>{request.componentType}</td><td>{slotText(request.currentSlot)}</td>
        <td>{request.status}</td><td>{new Date(request.submittedAt).toLocaleDateString()}</td><td><Button type="button" onClick={() => open(request)}>View</Button></td></tr>)}</tbody></table></div>}
    {data && data.total > data.limit && <div className="swap-actions"><Button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><span>Page {page} of {pages}</span><Button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button></div>}

    {detail && <article className="swap-card">
      <header><h2>{detail.request.student.fullName} — {detail.request.courseCode} {detail.request.componentType}</h2><Button type="button" onClick={() => { setDetail(null); setCompare(null); }}>Close</Button></header>
      <p>Student ID {detail.request.student.studentId} · {detail.request.student.major} · {semesterLabel(detail.request.student.currentSemester)} · Advisor: {detail.request.advisor?.fullName ?? 'Unassigned'}</p>
      <p>Status: {detail.request.status} · Submitted {new Date(detail.request.submittedAt).toLocaleString()}</p>
      <p>Current slot: {slotText(detail.request.currentSlot)}</p>
      {detail.request.preferenceNote && <p>Student note: {detail.request.preferenceNote}</p>}
      {detail.request.response && <p>Response by {detail.request.response.respondedByName}: {detail.request.response.note}</p>}
      <h3>Current schedule</h3>
      <ul>{detail.schedule.map((course) => <li key={course.courseCode}><strong>{course.courseCode}</strong> {course.courseName}: {['lecture', 'tutorial', 'lab'].filter((type) => course[type]).map((type) => `${type} ${slotText(course[type])}`).join(' | ')}</li>)}</ul>
      <h3>Alternative groups</h3>
      {compare?.error ? <p role="alert">{compare.error}</p> : !compare ? <p className="page-loading-state" role="status">Loading…</p> : !compare.alternatives.length ? <p>No other groups exist for this component.</p> :
        <div className="sc-table-wrap"><table className="sc-table"><thead><tr><th>Group</th><th>Meetings</th><th>Seats left</th><th>Clashes</th></tr></thead><tbody>
          {compare.alternatives.map((group) => <tr key={group.groupNumber}><td>{group.groupNumber}</td>
            <td>{group.meetings.map((m) => `${m.day} ${m.startTime}–${m.endTime} (${m.room})`).join(', ')}</td>
            <td className={group.hasSeats ? 'sc-ok' : 'sc-clash'}>{group.remainingSeats} / {group.maxCapacity}{group.hasSeats ? '' : ' (full)'}</td>
            <td className={group.clashFree ? 'sc-ok' : 'sc-clash'}>{group.clashFree ? 'No clash' : group.clashes.map((c) => `${c.courseCode} ${c.type} ${c.day} ${c.startTime}–${c.endTime}`).join('; ')}</td></tr>)}</tbody></table></div>}
    </article>}
  </section>;
}
