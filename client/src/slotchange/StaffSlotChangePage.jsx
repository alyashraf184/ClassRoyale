import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CircleCheck, CircleX, Filter, Repeat2, TriangleAlert, UserRound, Users } from 'lucide-react';
import useNavigationState from '../hooks/useNavigationState.js';
import Button from '../components/Button.jsx';
import Dropdown from '../components/Dropdown.jsx';
import LoadingState from '../components/LoadingState.jsx';
import { Change, useConfirm } from '../components/ConfirmDialog.jsx';
import { withReason } from '../utils/apiErrors.js';
import { semesterLabel } from '../utils/semester.js';
import ScheduleGrid, { meetingsFor } from '../swaps/ScheduleGrid.jsx';
import ScheduleComparison from '../comparison/ScheduleComparison.jsx';
import '../admin/admin.css';
import '../advising/advising.css';
import {
  call, COMPONENT_LABEL, ComponentTag, GroupOption, SlotCard, usableFirst, SlotMove, StatusPill, STATUS_LABEL, formatDateTime, meetingText, relativeDay, slotText,
} from './slotChangeUi.jsx';

// Requirements 43-48: Advisors (their students) and Coordinators (everyone) work through
// slot-change requests: a status inbox with search and filters, and a review view that compares
// every alternative group and approves the exact replacement or rejects.
const STATUS_TABS = ['pending', 'approved', 'rejected', 'withdrawn', ''];
// Course and advisor take several values (multi-select), like the student directory's filters.
const emptyFilters = { search: '', course: [], advisor: [], submittedFrom: '', submittedTo: '' };

export default function StaffSlotChangePage({ onBack, onSessionExpired, role, embedded = false, studentId = null, backLabel }) {
  const [status, setStatus] = useState(studentId ? '' : 'pending');
  const [filters, setFilters] = useState(emptyFilters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [options, setOptions] = useState(null);
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useNavigationState(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (studentId) return;
    call('/api/slot-change-requests/filter-options', onSessionExpired).then(setOptions).catch(() => setOptions(null));
  }, [onSessionExpired, studentId]);

  // Typing in the search box applies after a short pause.
  useEffect(() => {
    const timer = setTimeout(() => { setFilters((current) => (current.search === search.trim() ? current : { ...current, search: search.trim() })); setPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const params = new URLSearchParams({ page: String(page) });
      if (status) params.set('status', status);
      if (studentId) params.set('student', studentId);
      Object.entries(filters).forEach(([key, value]) => {
        if (Array.isArray(value)) value.filter(Boolean).forEach((item) => params.append(key, item));
        else if (value) params.set(key, value);
      });
      setData(await call(`/api/slot-change-requests?${params}`, onSessionExpired));
    } catch (failure) { setError(withReason('Slot-change requests could not be loaded', failure)); } finally { setLoading(false); }
  }, [filters, page, status, studentId, onSessionExpired]);
  useEffect(() => { if (!openId) void load(); }, [load, openId]);

  const setFilter = (key) => (event) => {
    const value = Array.isArray(event.target.value) ? event.target.value.filter(Boolean) : event.target.value;
    setFilters((current) => ({ ...current, [key]: value })); setPage(1);
  };
  // The date range counts as one filter.
  const activeFilterCount = [filters.course.length, filters.advisor.length, filters.submittedFrom || filters.submittedTo].filter(Boolean).length;
  const filtered = activeFilterCount > 0 || Boolean(search);
  const clearAll = () => { setFilters(emptyFilters); setSearch(''); setPage(1); };
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  const total = data ? Object.values(data.counts ?? {}).reduce((sum, count) => sum + count, 0) : 0;

  if (openId) {
    return <RequestReview requestId={openId} onSessionExpired={onSessionExpired}
      onClose={(message) => { setOpenId(null); if (message) setNotice(message); }} />;
  }

  return (
    <section className="student-schedule-page sc-page">
      {!embedded && (
        <div className="page-heading-row">
          {studentId ? <h2>Slot-change requests</h2> : <h1>Slot-change requests</h1>}
          {onBack && <Button variant="quiet" type="button" onClick={onBack}>{backLabel ?? 'Back to overview'}</Button>}
        </div>
      )}
      <p className="sc-intro">
        {studentId ? 'This student’s requests to move a lecture, tutorial or lab.'
          : role === 'coordinator' ? 'Requests from every advising student to move a lecture, tutorial or lab.'
            : 'Requests from your assigned advising students to move a lecture, tutorial or lab.'}
        {' '}Open a request to compare groups and decide.
      </p>
      {notice && <p className="sc-notice" role="status"><CircleCheck size={16} aria-hidden="true" /> {notice}</p>}

      <div className="sc-status-tabs" role="tablist" aria-label="Request status">
        {STATUS_TABS.map((value) => (
          <button key={value || 'all'} type="button" role="tab" aria-selected={status === value} className={`sc-status-tab${value ? ` is-${value}` : ''}`}
            onClick={() => { setStatus(value); setPage(1); }}>
            {value ? STATUS_LABEL[value] : 'All'}
            <span className="sc-status-tab-count">{data ? (value ? data.counts?.[value] ?? 0 : total) : '·'}</span>
          </button>
        ))}
      </div>

      {!studentId && (
        <>
          {/* Same search, Filters button and filter panel as the student directory. */}
          <form className="student-directory-filters" role="search" onSubmit={(event) => event.preventDefault()}>
            <input type="search" aria-label="Search slot-change requests" value={search} maxLength={200}
              placeholder="Search student name, ID or course code" onChange={(event) => setSearch(event.target.value)} />
            <Button type="button" aria-label={`Filters${activeFilterCount ? `, ${activeFilterCount} active` : ''}`}
              aria-expanded={filtersOpen} aria-controls="slot-change-filter-menu" onClick={() => setFiltersOpen((open) => !open)}>
              <Filter size={17} aria-hidden="true" />
              Filters{activeFilterCount ? ` (${activeFilterCount})` : ''}
            </Button>
            <Button variant="quiet" type="button" disabled={!filtered} onClick={clearAll}>Clear all</Button>
          </form>
          {filtersOpen && (
            <div className="student-directory-filter-menu" id="slot-change-filter-menu">
              <p className="filter-menu-heading">Filter slot-change requests</p>
              <div className="advising-search-field">
                <label htmlFor="slot-change-filter-course">Course</label>
                <Dropdown multiple id="slot-change-filter-course" value={filters.course} onChange={setFilter('course')}>
                  <option value="">All courses</option>
                  {(options?.courses ?? []).map((code) => <option key={code} value={code}>{code}</option>)}
                </Dropdown>
              </div>
              {role === 'coordinator' && (
                <div className="advising-search-field">
                  <label htmlFor="slot-change-filter-advisor">Assigned Advisor</label>
                  <Dropdown multiple id="slot-change-filter-advisor" value={filters.advisor} onChange={setFilter('advisor')}>
                    <option value="">All advisors</option>
                    <option value="unassigned">Unassigned students</option>
                    {(options?.advisors ?? []).map((advisor) => <option key={String(advisor.id)} value={String(advisor.id)}>{advisor.fullName}</option>)}
                  </Dropdown>
                </div>
              )}
              <div className="advising-search-field">
                <label htmlFor="slot-change-filter-from">Submitted from</label>
                <input id="slot-change-filter-from" type="date" value={filters.submittedFrom} max={filters.submittedTo || undefined} onChange={setFilter('submittedFrom')} />
              </div>
              <div className="advising-search-field">
                <label htmlFor="slot-change-filter-to">Submitted to</label>
                <input id="slot-change-filter-to" type="date" value={filters.submittedTo} min={filters.submittedFrom || undefined} onChange={setFilter('submittedTo')} />
              </div>
              {activeFilterCount > 0 && <Button variant="quiet" type="button" onClick={() => { setFilters({ ...emptyFilters, search: filters.search }); setPage(1); }}>Clear filters</Button>}
            </div>
          )}
        </>
      )}

      {error && <p className="form-error" role="alert">{error} <Button type="button" compact onClick={load}>Try again</Button></p>}
      {loading && !data ? <LoadingState label="Loading requests" /> : data && (!data.requests.length ? (
        <p className="sc-empty">
          {filtered ? 'No requests match these filters.' : status ? `No ${STATUS_LABEL[status].toLowerCase()} requests.` : 'No slot-change requests yet.'}
        </p>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table sc-table">
            <thead>
              <tr>
                {!studentId && <th scope="col">Student</th>}
                <th scope="col">Course</th>
                <th scope="col">Current slot</th>
                <th scope="col">Submitted</th>
                <th scope="col">Status</th>
                <th scope="col" className="row-actions"><span className="visually-hidden">Open</span></th>
              </tr>
            </thead>
            <tbody>
              {data.requests.map((request) => (
                <tr key={String(request.id)} className="sc-row" onClick={() => setOpenId(String(request.id))}>
                  {!studentId && <td><strong>{request.student.fullName}</strong><span className="sc-sub">{request.student.studentId}</span>
                    {/* Coordinators see every advisor's students, so each row names the advisor (no extra column). */}
                    {role === 'coordinator' && <span className={`sc-sub sc-advisor${request.advisor ? '' : ' is-unassigned'}`}><UserRound size={12} aria-hidden="true" /> {request.advisor?.fullName ?? 'No advisor'}</span>}</td>}
                  <td><strong>{request.courseCode}</strong> <ComponentTag type={request.componentType} /></td>
                  <td className="sc-slot-cell">{slotText(request.currentSlot)}</td>
                  <td title={formatDateTime(request.submittedAt)}>{relativeDay(request.submittedAt)}</td>
                  <td><StatusPill status={request.status} /></td>
                  <td className="row-actions">
                    <Button compact type="button" variant={request.canReview ? 'primary' : 'secondary'}
                      onClick={(event) => { event.stopPropagation(); setOpenId(String(request.id)); }}>
                      {request.canReview ? 'Review' : 'View'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      {data && data.total > data.limit && (
        <div className="sc-pager">
          <Button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span>Page {page} of {pages}</span>
          <Button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}
    </section>
  );
}

// Requirements 46-48: one request in full.
function RequestReview({ requestId, onClose, onSessionExpired }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [chosen, setChosen] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmDialog, askConfirm] = useConfirm();

  const load = useCallback(async () => {
    setError('');
    try { setData(await call(`/api/slot-change-requests/${encodeURIComponent(requestId)}`, onSessionExpired)); }
    catch (failure) { setError(withReason('The request could not be loaded', failure)); }
  }, [requestId, onSessionExpired]);
  useEffect(() => { void load(); }, [load]);

  const request = data?.request;
  const comparison = data?.comparison;
  const preferredNumbers = useMemo(() => (request?.preferredGroups ?? []).map((group) => group.groupNumber), [request]);
  // The student's choices first, then other available groups, then full or clashing ones.
  const alternatives = useMemo(() => usableFirst([...(comparison?.alternatives ?? [])]
    .sort((a, b) => Number(preferredNumbers.includes(b.groupNumber)) - Number(preferredNumbers.includes(a.groupNumber)))), [comparison, preferredNumbers]);
  // Start on the student's first choice that can still be approved.
  useEffect(() => {
    if (!data?.request?.canReview || data.compareError) return;
    const first = alternatives.find((group) => preferredNumbers.includes(group.groupNumber) && group.hasSeats && group.clashFree);
    setChosen(first?.groupNumber ?? null);
  }, [data, alternatives, preferredNumbers]);
  const choice = alternatives.find((group) => group.groupNumber === chosen);
  const preview = useMemo(() => {
    if (!data?.schedule) return [];
    if (!choice) return data.schedule;
    return data.schedule.map((course) => (course.courseCode === request.courseCode
      ? { ...course, [request.componentType]: { groupNumber: choice.groupNumber, meetings: choice.meetings } } : course));
  }, [data, choice, request]);

  if (error) return <section className="sc-page"><BackLink onClose={onClose} /><p className="form-error" role="alert">{error}</p></section>;
  if (!data) return <LoadingState label="Loading the request" />;

  const component = `${request.courseCode} ${COMPONENT_LABEL[request.componentType].toLowerCase()}`;
  const decidable = request.canReview && comparison && !data.compareError;

  function decide(status) {
    const approving = status === 'approved';
    askConfirm({
      tone: approving ? 'confirm' : 'danger', icon: approving ? Repeat2 : CircleX,
      eyebrow: approving ? 'Approve slot change' : 'Reject slot change',
      title: approving ? `Move ${request.student.fullName} to ${COMPONENT_LABEL[request.componentType]} Group ${choice.groupNumber}?` : `Reject ${request.student.fullName}’s request?`,
      details: [
        ['Student', `${request.student.fullName}${request.student.studentId ? ` · ${request.student.studentId}` : ''}`],
        ['Course', component],
        approving ? ['Slot', <Change from={slotText(request.currentSlot)} to={slotText(choice)} />] : ['Slot', slotText(request.currentSlot)],
      ],
      effects: approving ? [
        ['note', `The student’s schedule changes now and one seat moves from Group ${request.currentSlot.groupNumber} to Group ${choice.groupNumber}.`],
        ['kept', 'The schedule stays Ready for Student Review until it is processed.'],
        ...(preferredNumbers.length && !preferredNumbers.includes(choice.groupNumber)
          ? [['note', `This is not one of the groups the student asked for (Group ${preferredNumbers.join(' or ')}).`]] : []),
        ['note', 'The student is notified.'],
      ] : [['kept', 'The student keeps their current slot.'], ['note', 'The student is notified.']],
      noteLabel: 'Note to the student (optional)',
      confirmLabel: approving ? 'Approve and move' : 'Reject request',
    }, async (note) => {
      setBusy(true); setActionError('');
      try {
        const result = await call(`/api/slot-change-requests/${encodeURIComponent(requestId)}/decision`, onSessionExpired, {
          method: 'POST', body: JSON.stringify({ status, note, revision: request.revision, ...(approving ? { groupNumber: choice.groupNumber } : {}) }),
        });
        onClose(result.message);
      } catch (failure) { setActionError(failure.message); setChosen(null); await load(); } finally { setBusy(false); }
    });
  }

  return (
    <section className="sc-page sc-review">
      {confirmDialog}
      <BackLink onClose={onClose} />
      <header className="sc-review-header">
        <div>
          <span className="sc-eyebrow">Slot-change request</span>
          <h2>{request.courseCode} <ComponentTag type={request.componentType} /></h2>
          <p>{request.courseName}</p>
        </div>
        <StatusPill status={request.status} />
      </header>

      <dl className="sc-student-strip">
        <div><dt>Student</dt><dd>{request.student.fullName}</dd></div>
        <div><dt>Student ID</dt><dd>{request.student.studentId ?? '—'}</dd></div>
        <div><dt>Programme</dt><dd>{[request.student.major, request.student.currentSemester && semesterLabel(request.student.currentSemester)].filter(Boolean).join(' · ') || '—'}</dd></div>
        <div><dt>Advisor</dt><dd>{request.advisor?.fullName ?? 'Unassigned'}</dd></div>
        <div><dt>Submitted</dt><dd>{formatDateTime(request.submittedAt)}</dd></div>
      </dl>

      <div className="sc-review-request">
        <SlotCard slot={request.currentSlot} label="Wants to leave" />
        <div className="sc-review-asks">
          <div className="sc-preferred">
            <span className="sc-slot-label">Would accept</span>
            {request.preferredGroups?.length
              ? <ul>{request.preferredGroups.map((group) => <li key={group.groupNumber}><strong>Group {group.groupNumber}</strong> {meetingsFor(group).map((m) => meetingText(m, { room: false })).join(', ')}</li>)}</ul>
              : <p>Any group that fits their schedule.</p>}
          </div>
          <blockquote className="sc-quote"><span>Reason</span>{request.preferenceNote || 'No reason given.'}</blockquote>
        </div>
      </div>

      {request.response && (
        <section className={`sc-response is-${request.status}`}>
          <h3>{request.status === 'approved' ? 'Approved' : 'Rejected'} by {request.response.respondedByName ?? 'staff'} · {formatDateTime(request.response.respondedAt)}</h3>
          {request.response.replacementSlot && <SlotMove from={request.currentSlot} to={request.response.replacementSlot} />}
          {request.response.note && <blockquote className="sc-quote"><span>Note to the student</span>{request.response.note}</blockquote>}
        </section>
      )}
      {request.status === 'withdrawn' && <p className="sc-window"><Users size={18} aria-hidden="true" /><span>The student withdrew this request {formatDateTime(request.withdrawnAt)}.</span></p>}

      {request.status === 'pending' && <>
        {data.compareError && <p className="sc-window is-warning"><TriangleAlert size={18} aria-hidden="true" /><span>{data.compareError} Reject the request, or refresh if the schedule changes back.</span></p>}
        {!request.canReview && <p className="sc-window"><Users size={18} aria-hidden="true" /><span>Only the student’s assigned Advisor or a Coordinator can decide this request.</span></p>}
        {actionError && <p className="form-error" role="alert">{actionError}</p>}

        {comparison && (
          <section aria-labelledby="sc-alt-heading">
            <h3 id="sc-alt-heading" className="sc-section-heading">{decidable ? 'Choose the replacement group' : 'Other groups'}</h3>
            {!alternatives.length ? <p className="sc-empty">{request.courseCode} has no other {COMPONENT_LABEL[request.componentType].toLowerCase()} groups.</p> : (
              <div className="sc-alternatives" role={decidable ? 'radiogroup' : undefined} aria-labelledby="sc-alt-heading">
                {alternatives.map((group) => (
                  <GroupOption key={group.groupNumber} group={group} selected={chosen === group.groupNumber} readOnly={!decidable} busy={busy}
                    badge={preferredNumbers.includes(group.groupNumber) ? 'Student’s choice' : null}
                    onToggle={() => setChosen(chosen === group.groupNumber ? null : group.groupNumber)} />
                ))}
              </div>
            )}
          </section>
        )}

        {request.canReview && (
          <div className="sc-decision-bar">
            <span>{choice ? <>Move to <strong>Group {choice.groupNumber}</strong> ({meetingsFor(choice).map((m) => meetingText(m, { room: false })).join(', ')})</> : decidable ? 'Pick a group above to approve, or reject the request.' : 'This request can only be rejected.'}</span>
            <div>
              <Button variant="danger-outline" type="button" disabled={busy} onClick={() => decide('rejected')}>Reject</Button>
              <Button variant="primary" type="button" disabled={busy || !choice || !decidable} onClick={() => decide('approved')}>
                {choice ? `Approve Group ${choice.groupNumber}` : 'Approve'}
              </Button>
            </div>
          </div>
        )}
      </>}

      {request.status === 'pending' && choice && data.schedule.length > 0 && <ScheduleComparison
        before={{ courses: data.schedule }} after={{ courses: preview }}
        beforeLabel="Current student schedule" afterLabel={`If Group ${choice.groupNumber} is approved`}
        note="Preview only. Selecting a group does not change the schedule. Approval still rechecks capacity, clashes and the current request." />}
      {data.schedule.length > 0 && (
        <section aria-labelledby="sc-preview-heading">
          <h3 id="sc-preview-heading" className="sc-section-heading">
            {choice ? `Weekly schedule with Group ${choice.groupNumber}` : 'Student’s weekly schedule'}
          </h3>
          <ScheduleGrid courses={preview} highlight={{ courseCode: request.courseCode, type: request.componentType }} />
        </section>
      )}
    </section>
  );
}

function BackLink({ onClose }) {
  return <Button variant="quiet" type="button" className="sc-back" onClick={() => onClose()}><ArrowLeft size={16} aria-hidden="true" /> Back to requests</Button>;
}
