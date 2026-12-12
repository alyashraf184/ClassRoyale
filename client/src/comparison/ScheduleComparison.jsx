import { useId } from 'react';
import { ArrowRight, ArrowLeftRight } from 'lucide-react';
import { compareSchedules, COMPARISON_DAYS } from './scheduleComparison.js';
import './scheduleComparison.css';

const kindLabel = { added: 'Added', removed: 'Removed', moved: 'Moved', changed: 'Changed' };
const typeLabel = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab', course: 'Course', credits: 'Credits', project: 'Season' };

function ComparisonWeek({ snapshot, highlights, side }) {
  const entries = snapshot.courses.flatMap((course) => ['lecture', 'tutorial', 'lab'].flatMap((type) =>
    (course[type]?.meetings ?? []).map((meeting) => ({ ...meeting, courseCode: course.courseCode, type, group: course[type].groupNumber, kind: highlights[`${course.key}:${type}`] }))));
  const days = COMPARISON_DAYS.filter((day) => day !== 'Friday' || entries.some((entry) => entry.day === day));
  return <div className="comparison-week">
    {days.map((day) => <section className="comparison-day" key={day}><h4>{day}</h4>
      {!entries.some((entry) => entry.day === day) ? <p className="comparison-muted">No assigned sessions</p> :
        entries.filter((entry) => entry.day === day).sort((a, b) => a.startTime.localeCompare(b.startTime)).map((entry, index) =>
          <div className={`comparison-session${entry.kind ? ` is-${entry.kind}` : ''}`} key={`${entry.courseCode}:${entry.type}:${index}`}>
            <strong>{entry.courseCode} · {typeLabel[entry.type]}</strong>
            <span>{entry.startTime || '?'}–{entry.endTime || '?'} · Group {entry.group}{entry.room ? ` · ${entry.room}` : ''}</span>
            {entry.kind && <small>{side === 'before' ? entry.kind === 'removed' ? 'Removed in after' : 'Before change' : entry.kind === 'added' ? 'New in after' : 'After change'}</small>}
          </div>)}
    </section>)}
    {snapshot.courses.some((course) => !['lecture', 'tutorial', 'lab'].some((type) => course[type])) && <p className="comparison-muted">Some courses have no assigned sessions yet.</p>}
    {snapshot.bachelorProject && <p><strong>Bachelor project:</strong> {snapshot.bachelorProject.season}</p>}
  </div>;
}

export default function ScheduleComparison({ before, after, beforeLabel = 'Current schedule', afterLabel = 'Proposed schedule', note, busy = false }) {
  const id = useId();
  const result = compareSchedules(before, after);
  const metrics = [['courses', 'Courses'], ['courseCredits', 'Course credits'], ['campusDays', 'Campus days'], ['gapMinutes', 'Gap minutes / week']];
  return <section className="schedule-comparison" aria-labelledby={`${id}-title`}>
    <header className="comparison-heading"><h2 id={`${id}-title`}><ArrowLeftRight size={20} aria-hidden="true" /> Schedule Before &amp; After</h2>
      <span className="comparison-count" role="status">{busy ? 'Updating saved comparison…' : `${result.changes.length} change${result.changes.length === 1 ? '' : 's'}`}</span>
    </header>
    {note && <p className="comparison-note">{note}</p>}
    <div className="comparison-metrics" aria-label="Schedule impact">{metrics.map(([key, label]) => <div key={key}><span>{label}</span>
      <strong><span aria-label={`${label} before`}>{result.beforeMetrics[key] ?? '—'}</span><ArrowRight size={14} aria-label="changes to" /><span aria-label={`${label} after`}>{result.afterMetrics[key] ?? '—'}</span></strong>
    </div>)}</div>
    <p className="comparison-muted">Course credits exclude a separately selected bachelor project. Gaps are the time between assigned sessions on the same day. “—” means details were not supplied.</p>
    {!result.changes.length ? <p className="comparison-empty">No course, session or bachelor-project changes compared with this baseline.</p> : <ul className="comparison-changes">
      {result.changes.map((change) => <li className={`is-${change.kind}`} key={change.id}>
        <div className="comparison-change-title"><strong>{change.courseCode} · {typeLabel[change.type]}</strong><span>{kindLabel[change.kind]}</span></div>
        <div className="comparison-pair"><div><small>{beforeLabel}</small><p>{change.beforeText}</p></div><div><small>{afterLabel}</small><p>{change.afterText}</p></div></div>
      </li>)}
    </ul>}
    <details className="comparison-timetables"><summary>Show before and after timetables</summary>
      <div className="comparison-pair"><section aria-label={`Before: ${beforeLabel}`}><h3>{beforeLabel}</h3><ComparisonWeek snapshot={result.before} highlights={result.highlights} side="before" /></section>
        <section aria-label={`After: ${afterLabel}`}><h3>{afterLabel}</h3><ComparisonWeek snapshot={result.after} highlights={result.highlights} side="after" /></section></div>
    </details>
  </section>;
}
