import { useEffect, useState } from 'react';
import { ArrowRight, Clock3, ListChecks, TriangleAlert } from 'lucide-react';
import Button from '../components/Button.jsx';
import LoadingState from '../components/LoadingState.jsx';
import StudentSchedulePage from '../StudentSchedulePage.jsx';
import StaffSlotChangePage from '../slotchange/StaffSlotChangePage.jsx';
import { CreateDraftSchedulePanel } from '../advising/AdvisingStudentDetails.jsx';
import './priority.css';

const labels = { overdue: 'Deadline passed', today: 'Due today', urgent: 'Within 3 days', soon: 'Within 7 days', upcoming: 'Upcoming', undated: 'No date recorded' };
const dateText = (date) => date ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`)) : 'No deadline recorded';
const PAGE_SIZE = 12;
export default function AdvisorPriorityPage({ role, onNavigate, onBack, onSessionExpired }) {
  const [data, setData] = useState(null), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0), [search, setSearch] = useState(''), [priority, setPriority] = useState('');
  const [showWaiting, setShowWaiting] = useState(false), [page, setPage] = useState(0), [selected, setSelected] = useState(null);
  useEffect(() => {
    if (selected) return;
    const controller = new AbortController(); setLoading(true); setError('');
    (async () => {
      try {
        const response = await fetch('/api/advisor-priority', { credentials: 'include', signal: controller.signal });
        if (response.status === 401) { onSessionExpired(); return; }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Unable to load priority cases.');
        if (!controller.signal.aborted) setData(result);
      } catch (failure) { if (!controller.signal.aborted) setError(failure.message); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    const tick = () => setRefresh((value) => value + 1), timer = setInterval(tick, 60_000);
    window.addEventListener('focus', tick);
    return () => { controller.abort(); clearInterval(timer); window.removeEventListener('focus', tick); };
  }, [refresh, selected, onSessionExpired]);
  const backToQueue = () => { setSelected(null); setRefresh((value) => value + 1); };
  if (selected) return <section className="priority-box">
    <Button variant="quiet" onClick={backToQueue}>Back to Priority Box</Button>
    <p className="priority-context">{selected.student.fullName} · {selected.student.studentId || 'Student ID not recorded'} · {selected.title}</p>
    {selected.action.kind === 'slot-change' ? <StaffSlotChangePage studentId={selected.student.id} role={role} onBack={backToQueue} backLabel="Back to Priority Box" onSessionExpired={onSessionExpired} />
      : selected.action.kind === 'create-draft' ? <CreateDraftSchedulePanel studentId={selected.student.id} onBack={backToQueue} onSessionExpired={onSessionExpired}
        onCreated={() => setSelected((current) => ({ ...current, action: { kind: 'schedule' } }))} />
        : <StudentSchedulePage studentId={selected.student.id} onBack={backToQueue} onSessionExpired={onSessionExpired} />}
  </section>;
  const query = search.trim().toLowerCase();
  const rows = (data?.cases ?? []).filter((item) => (showWaiting || item.actionable) && (!priority || item.priority === priority)
    && (!query || [item.student.fullName, item.student.studentId, item.advisor?.fullName, item.title, item.term?.name].some((value) => String(value ?? '').toLowerCase().includes(query))));
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE)), currentPage = Math.min(page, pageCount - 1);
  return <section className="priority-box" aria-labelledby="priority-box-title">
    <div className="page-heading-row"><h1 id="priority-box-title">Advisor Priority Box</h1><div className="priority-actions">
      <Button disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh</Button><Button variant="quiet" onClick={onBack}>Back to overview</Button>
    </div></div>
    <p>Focus on cases you can advance. Your actionable cases come first, then deadline urgency, then the longest waiting time.</p>
    <p className="priority-muted">Deadlines use Cairo dates. A high priority is a prompt to review, not permission to bypass a deadline, capacity check or approval rule.</p>
    {loading && <LoadingState label="Ranking advising cases" />}
    {error && <div role="alert"><p>{error}</p><Button onClick={() => setRefresh((value) => value + 1)}>Try again</Button></div>}
    {!loading && !error && data && <>
      <p className="priority-context">{data.scope} · Checked {dateText(data.today)} (Cairo)</p>
      <div className="priority-summary" aria-label="Priority queue summary">
        <div><ListChecks size={20} aria-hidden="true" /><strong>{data.summary.actionable}</strong><span>Actionable cases</span></div>
        <div><TriangleAlert size={20} aria-hidden="true" /><strong>{data.summary.urgent}</strong><span>Urgent or past deadline</span></div>
        <div><Clock3 size={20} aria-hidden="true" /><strong>{data.summary.waiting}</strong><span>Waiting on someone else</span></div>
      </div>
      <form className="priority-filters" onSubmit={(event) => event.preventDefault()}>
        <label>Search cases<input type="search" value={search} maxLength={200} placeholder="Student name, ID, advisor or case" onChange={(event) => { setSearch(event.target.value); setPage(0); }} /></label>
        <label>Priority<select value={priority} onChange={(event) => { setPriority(event.target.value); setPage(0); }}><option value="">All priorities</option>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="priority-waiting"><input type="checkbox" checked={showWaiting} onChange={(event) => { setShowWaiting(event.target.checked); setPage(0); }} />Include waiting cases</label>
        <Button variant="quiet" disabled={!search && !priority && !showWaiting} onClick={() => { setSearch(''); setPriority(''); setShowWaiting(false); setPage(0); }}>Clear filters</Button>
      </form>
      <p role="status">{rows.length} matching case{rows.length === 1 ? '' : 's'}</p>
      {!rows.length && <p>No cases match this view. Clear filters or include waiting cases to check work owned by someone else.</p>}
      <ol className="priority-cases" start={currentPage * PAGE_SIZE + 1}>{rows.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE).map((item) => <li key={item.id} className={`priority-case is-${item.priority}${item.actionable ? '' : ' is-waiting'}`}>
        <div className="priority-case-heading"><h2>{item.student.fullName}</h2><span className="priority-tag">{labels[item.priority]}</span></div>
        <p className="priority-context">{item.student.studentId || 'Student ID not recorded'} · {item.advisor?.fullName || 'Advisor unassigned'}</p>
        <h3>{item.title}</h3><p>{item.reason}</p>
        <dl className="priority-case-facts"><div><dt>Related term</dt><dd>{item.term?.name || 'Not recorded'}</dd></div><div><dt>Advising deadline</dt><dd>{dateText(item.deadline)}</dd></div>
          <div><dt>Time open</dt><dd>{item.waitingDays === null ? 'Not recorded' : `${item.waitingDays} days`}</dd></div><div><dt>Next owner</dt><dd>{item.owner === 'staff' ? 'Advisor or Coordinator' : item.owner}</dd></div></dl>
        <p className="priority-muted">{item.deadlineBasis}</p>
        {item.action ? <Button onClick={() => item.action.destination ? onNavigate(item.action.destination) : setSelected(item)}>{item.action.label}<ArrowRight size={16} aria-hidden="true" /></Button>
          : <p className="priority-waiting-note">Waiting on {item.owner}. No decision action is offered for your role.</p>}
      </li>)}</ol>
      {pageCount > 1 && <nav className="priority-pagination" aria-label="Priority queue pages"><Button disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>Previous</Button><span>Page {currentPage + 1} of {pageCount}</span><Button disabled={currentPage + 1 >= pageCount} onClick={() => setPage(currentPage + 1)}>Next</Button></nav>}
    </>}
  </section>;
}
