import { useEffect, useState } from 'react';
import { CalendarClock, ArrowRight, Clock3, CircleCheck } from 'lucide-react';
import Button from '../components/Button.jsx';
import LoadingState from '../components/LoadingState.jsx';
import './deadlines.css';

const dateText = (value) => value ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${value}T00:00:00Z`)) : 'Date not set';
function timing(item) {
  if (item.state === 'completed') return 'Completed';
  if (item.state === 'closed') return item.optional ? 'Window closed' : 'Date passed';
  if (item.state === 'today') return 'Due today';
  if (item.state === 'undated') return 'Confirm the date';
  return `${item.daysRemaining} day${item.daysRemaining === 1 ? '' : 's'} left`;
}
export default function DeadlineRescuePage({ onNavigate, onBack, onSessionExpired }) {
  const [data, setData] = useState(null), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    (async () => {
      try {
        const response = await fetch('/api/deadline-rescue/me', { credentials: 'include', signal: controller.signal });
        if (response.status === 401) { onSessionExpired(); return; }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Unable to load your deadlines.');
        if (!controller.signal.aborted) setData(result);
      } catch (failure) { if (!controller.signal.aborted) setError(failure.message); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    // Recheck dates after midnight, backgrounding, or a long-lived open page.
    const timer = setInterval(() => setRefresh((value) => value + 1), 60_000);
    const focus = () => setRefresh((value) => value + 1);
    window.addEventListener('focus', focus);
    return () => { controller.abort(); clearInterval(timer); window.removeEventListener('focus', focus); };
  }, [refresh, onSessionExpired]);
  return <section className="deadline-rescue" aria-labelledby="deadline-rescue-title">
    <div className="page-heading-row"><h1 id="deadline-rescue-title">Deadline Rescue Center</h1>
      <div className="deadline-actions"><Button disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh</Button><Button variant="quiet" onClick={onBack}>Back to overview</Button></div>
    </div>
    <p className="deadline-intro">Your important dates, what is waiting, and where to go next. All countdowns use Cairo calendar dates.</p>
    {loading && <LoadingState label="Checking your deadlines" />}
    {error && <div role="alert"><p>{error}</p><Button onClick={() => setRefresh((value) => value + 1)}>Try again</Button></div>}
    {!loading && !error && data && <>
      <div className="deadline-summary" aria-label="Deadline summary">
        <div><CalendarClock size={20} aria-hidden="true" /><strong>{data.summary.dueSoon}</strong><span>Due within 3 days</span></div>
        <div><Clock3 size={20} aria-hidden="true" /><strong>{data.summary.closed}</strong><span>Dates passed</span></div>
        <div><CircleCheck size={20} aria-hidden="true" /><strong>{data.summary.completed}</strong><span>Completed</span></div>
      </div>
      <p className="deadline-context">{data.term ? data.term.name : 'No relevant academic term found'} · Checked {dateText(data.today)} (Cairo)</p>
      {!data.deadlines.length && <p role="status">No deadlines are available for your current records. Check with student services if you expect a term or installment date.</p>}
      <div className="deadline-list">{data.deadlines.map((item) => <article key={item.id} className={`deadline-card is-${item.state}`}>
        <div className="deadline-card-heading"><h2>{item.title}</h2><span className="deadline-state">{timing(item)}</span></div>
        <p className="deadline-date"><time dateTime={item.date || undefined}>{dateText(item.date)}</time>{item.date && ' · End of day, Cairo time'}</p>
        {item.configuredSwapDate && item.date !== item.configuredSwapDate && <p className="deadline-context">Configured swap deadline: {dateText(item.configuredSwapDate)}. The term starts {dateText(item.termStartDate)}, so swaps close earlier.</p>}
        <p>{item.description}</p>
        <div className="deadline-next"><strong>{item.state === 'completed' ? 'Status' : item.owner === 'advisor' ? 'Waiting on staff' : 'Your next step'}</strong><p>{item.blocker}</p>
          {item.state === 'closed' && !item.optional && <p>This date has passed. Contact your advisor or student services about the next available action.</p>}
        </div>
        <Button onClick={() => onNavigate(item.action.destination)}>{item.action.label}<ArrowRight size={16} aria-hidden="true" /></Button>
      </article>)}</div>
      {data.tasks.length > 0 && <section className="deadline-task-section" aria-labelledby="deadline-tasks"><h2 id="deadline-tasks">Needs attention · no separate deadline recorded</h2>
        {data.tasks.map((item) => <article className="deadline-card" key={item.id}><h3>{item.title}</h3><p>{item.description}</p><Button onClick={() => onNavigate(item.action.destination)}>{item.action.label}</Button></article>)}
      </section>}
      {data.milestones.length > 0 && <section className="deadline-milestones" aria-labelledby="deadline-key-dates"><h2 id="deadline-key-dates">Academic calendar</h2><p>Informational dates, separate from your action deadlines.</p>
        <dl>{data.milestones.map((item) => <div key={item.id}><dt>{item.title}</dt><dd><time dateTime={item.date}>{dateText(item.date)}</time></dd></div>)}</dl>
      </section>}
    </>}
  </section>;
}
