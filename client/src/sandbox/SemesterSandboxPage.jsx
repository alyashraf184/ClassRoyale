import { useEffect, useState } from 'react';
import Button from '../components/Button.jsx';
import LoadingState from '../components/LoadingState.jsx';
import ScheduleGrid from '../swaps/ScheduleGrid.jsx';
import ScheduleComparison from '../comparison/ScheduleComparison.jsx';
import { SANDBOX_TYPES, clonePlan, emptyPlan, addSandboxCourse, chooseSandboxGroup, inspectSandbox } from './sandboxSimulation.js';
import './sandbox.css';

const plansFrom = (baseline) => ({ A: clonePlan(baseline), B: clonePlan(baseline) });
const groupLabel = (group) => `Group ${group.groupNumber} · ${group.meetings.map((meeting) => `${meeting.day} ${meeting.startTime}–${meeting.endTime}`).join('; ')} · ${group.remainingCapacity == null ? 'seats unknown' : group.remainingCapacity === 0 ? 'currently full' : `${group.remainingCapacity} seats now`}`;

export default function SemesterSandboxPage({ role, onBack, onSessionExpired }) {
  const staff = ['advisor', 'coordinator'].includes(role);
  const [students, setStudents] = useState([]), [studentId, setStudentId] = useState('');
  const [termId, setTermId] = useState(''), [context, setContext] = useState(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [retry, setRetry] = useState(0);
  const [plans, setPlans] = useState(plansFrom()), [active, setActive] = useState('A'), [search, setSearch] = useState('');
  const [compareWith, setCompareWith] = useState('baseline'), [notice, setNotice] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setContext(null);
    setPlans(plansFrom()); setActive('A'); setSearch(''); setNotice('');
    (async () => {
      try {
        let target = studentId;
        if (staff) {
          const response = await fetch('/api/semester-sandbox/students', { credentials: 'include', signal: controller.signal });
          if (response.status === 401) { onSessionExpired(); return; }
          const result = await response.json();
          if (!response.ok) throw new Error(result.error || 'Unable to load Sandbox students.');
          if (controller.signal.aborted) return;
          setStudents(result.students);
          if (!target || !result.students.some((student) => student.id === target)) {
            if (target) throw new Error('This student is no longer available. Select a student again.');
            target = result.students[0]?.id;
          }
          if (!target) return;
        }
        const query = new URLSearchParams();
        if (staff) query.set('studentId', target);
        if (termId) query.set('termId', termId);
        const response = await fetch(`/api/semester-sandbox/context?${query}`, { credentials: 'include', signal: controller.signal });
        if (response.status === 401) { onSessionExpired(); return; }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Unable to load Semester Sandbox.');
        if (!controller.signal.aborted) { setContext(result); setPlans(plansFrom(result.baseline)); }
      } catch (failure) { if (!controller.signal.aborted) setError(failure.message); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [staff, studentId, termId, retry, onSessionExpired]);
  const plan = plans[active], other = active === 'A' ? 'B' : 'A';
  const update = (operation) => { setPlans((current) => ({ ...current, [active]: operation(current[active]) })); setNotice(''); };
  const diagnostic = context ? inspectSandbox(plan, context.offerings, context.allowance, context.baseline) : null;
  const offers = (context?.offerings ?? []).filter((offering) => !plan.courses.some((course) => course.course === offering.course)
    && `${offering.courseCode} ${offering.courseName}`.toLowerCase().includes(search.trim().toLowerCase()));
  return <section className="semester-sandbox" aria-labelledby="sandbox-title">
    <div className="page-heading-row"><h1 id="sandbox-title">Semester Sandbox</h1><Button onClick={onBack}>Back to overview</Button></div>
    <p className="sandbox-banner"><strong>Try ideas without changing your real schedule.</strong> Plan A and Plan B live only on this page. Leaving, reloading, changing student/term, or reloading source data discards both plans. Nothing here submits a request, reserves a seat or makes a payment.</p>
    {staff && <label className="sandbox-selector">Student<select aria-label="Sandbox student" value={studentId || context?.student.id || students[0]?.id || ''} disabled={loading}
      onChange={(event) => { setStudentId(event.target.value); setTermId(''); }}><option value="">Choose a student</option>{students.map((student) => <option key={student.id} value={student.id}>{student.fullName} · {student.studentId || 'ID not recorded'}</option>)}</select></label>}
    {loading && <LoadingState label="Loading Sandbox source data" />}
    {error && <div role="alert"><p>{error}</p><Button onClick={() => { setTermId(''); setStudentId(''); setRetry((value) => value + 1); }}>Try again</Button></div>}
    {!loading && !error && !context && <p>No assigned active advising students are available.</p>}
    {!loading && !error && context && <>
      <p>{context.student.fullName} · {context.student.studentId || 'Student ID not recorded'} · {context.student.major || 'Major not recorded'} · Current semester {context.student.currentSemester ?? 'unknown'}</p>
      <div className="sandbox-controls"><label className="sandbox-selector">Term<select aria-label="Sandbox term" value={context.term?.id || ''}
        onChange={(event) => setTermId(event.target.value)}><option value="" disabled>Choose a term</option>{context.terms.map((term) => <option key={term.id} value={term.id}>{term.name}</option>)}</select></label>
        <Button onClick={() => setRetry((value) => value + 1)}>Reload source data (discard plans)</Button></div>
      <p className="sandbox-muted">{context.baselineLabel}: {context.baselineNote}</p>
      <p className="sandbox-muted">Source checked {new Date(context.checkedAt).toLocaleString()}. Seat counts are a snapshot. Offerings use the student’s current major, semester and passed prerequisites; future progression is not predicted. Mandatory-course, project, payment and final registration checks still belong to the real workflows.</p>
      {context.availabilityMessage && <p role="status">{context.availabilityMessage}</p>}
      {!context.term ? <p>No current or future terms are recorded yet.</p> : <>
        {!context.offerings.length && <p role="status">No eligible published offerings are available for this student and term. No future classes or groups have been assumed.</p>}
        <div className="sandbox-controls" role="group" aria-label="Choose experimental plan">{['A', 'B'].map((key) => <Button key={key} aria-pressed={active === key} variant={active === key ? 'primary' : 'secondary'} onClick={() => { setActive(key); setNotice(''); }}>Plan {key}</Button>)}</div>
        <h2>Editing Plan {active}</h2>
        <div className="sandbox-controls"><Button onClick={() => { setPlans((current) => ({ ...current, [other]: clonePlan(current[active]) })); setNotice(`Plan ${active} copied to Plan ${other}.`); }}>Copy Plan {active} to Plan {other}</Button>
          <Button onClick={() => { update(() => clonePlan(context.baseline)); setNotice(`Plan ${active} reset to the starting plan.`); }}>Reset Plan {active} to baseline</Button>
          <Button onClick={() => { update(emptyPlan); setNotice(`Plan ${active} cleared.`); }}>Clear Plan {active}</Button></div>
        {notice && <p role="status">{notice}</p>}
        <div className="sandbox-metrics" aria-label={`Plan ${active} metrics`}>
          <div><span>Course credits</span><strong>{diagnostic.metrics.courseCredits ?? 'Unknown'}</strong></div><div><span>Campus days</span><strong>{diagnostic.metrics.campusDays}</strong></div><div><span>Gap minutes / week</span><strong>{diagnostic.metrics.gapMinutes ?? 'Unknown'}</strong></div>
          <div><span>Current recorded allowance</span><strong>{diagnostic.allowed ?? 'Unknown'}{diagnostic.extra > 0 ? ` + ${diagnostic.extra} settled extra` : ''}</strong></div>
        </div>
        <p className="sandbox-muted">Metrics cover assigned sessions only; missing groups can make a plan look lighter. Course credits exclude the bachelor project. Allowance is based on current records and may change in a future term.</p>
        <section className="sandbox-checks" aria-labelledby="sandbox-checks-title"><h3 id="sandbox-checks-title">Simulation checks · Plan {active}</h3>
          {!plan.courses.length && !plan.bachelorProject ? <p>Your experimental plan is empty. Add a course below.</p> : diagnostic.issues.length ? <ul>{diagnostic.issues.map((issue, index) => <li key={`${issue.kind}:${index}`}><strong>{issue.kind === 'clash' ? 'Clash: ' : ''}</strong>{issue.message}</li>)}</ul> : <p>No issues found by these simulation checks. This is not registration approval or a seat guarantee.</p>}
        </section>
        <section aria-labelledby="sandbox-courses-title"><h3 id="sandbox-courses-title">Courses in Plan {active}</h3>
          {!plan.courses.length && <p>No courses selected.</p>}
          <ul className="sandbox-course-list">{plan.courses.map((course) => {
            const offering = context.offerings.find((item) => item.course === course.course);
            const types = SANDBOX_TYPES.filter((type) => offering?.requiredTypes.includes(type) || course[type] || offering?.groups.some((group) => group.type.toLowerCase() === type));
            return <li key={course.course}><div className="sandbox-course-heading"><h4>{course.courseCode} · {course.courseName}</h4><span>{course.creditHours ?? 'Unknown'} credits</span>
              <Button compact aria-label={`Remove ${course.courseCode} from Plan ${active}`} onClick={() => update((current) => ({ ...clonePlan(current), courses: clonePlan(current).courses.filter((item) => item.course !== course.course) }))}>Remove</Button></div>
              {!offering && <p>Current eligible offering unavailable. You can remove this course, or keep its copied meetings for comparison.</p>}
              <div className="sandbox-groups">{types.map((type) => {
                const groups = offering?.groups.filter((group) => group.type.toLowerCase() === type) ?? [];
                const selected = course[type]?.groupNumber || '';
                return <label key={type}>{course.courseCode} {type}<select aria-label={`${course.courseCode} ${type} group`} value={selected} disabled={!offering}
                  onChange={(event) => update((current) => chooseSandboxGroup(current, course.course, type, groups.find((group) => group.groupNumber === event.target.value)))}>
                  <option value="">Not assigned</option>{selected && !groups.some((group) => group.groupNumber === selected) && <option value={selected}>Copied group {selected} · unavailable</option>}
                  {groups.map((group) => <option key={group.groupNumber} value={group.groupNumber}>{groupLabel(group)}</option>)}
                </select></label>;
              })}</div>
            </li>;
          })}</ul>
          {plan.bachelorProject && <p>Bachelor project: {plan.bachelorProject.season} (copied for comparison; not validated here).</p>}
        </section>
        <section aria-labelledby="sandbox-add-title"><h3 id="sandbox-add-title">Try another course</h3><label className="sandbox-selector">Search offerings<input type="search" maxLength={150} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Course code or name" /></label>
          <p>{offers.length} available course{offers.length === 1 ? '' : 's'} matching your search and not already in this plan.</p>
          <div className="sandbox-offerings">{offers.map((offering) => <div key={offering.id}><span><strong>{offering.courseCode}</strong> · {offering.courseName} · {offering.creditHours} credits</span><Button compact aria-label={`Try ${offering.courseCode} in Plan ${active}`} onClick={() => update((current) => addSandboxCourse(current, offering))}>Try course</Button></div>)}</div>
        </section>
        <section aria-labelledby="sandbox-timetable-title"><h3 id="sandbox-timetable-title">Plan {active} timetable · simulation</h3><ScheduleGrid courses={plan.courses} /></section>
        <label className="sandbox-selector">Compare active plan with<select value={compareWith} onChange={(event) => setCompareWith(event.target.value)}><option value="baseline">Starting visible schedule / empty baseline</option><option value="other">Other experimental plan (Plan {other})</option></select></label>
        <ScheduleComparison before={compareWith === 'baseline' ? context.baseline : plans[other]} after={plan}
          beforeLabel={compareWith === 'baseline' ? context.baselineLabel : `Experimental Plan ${other}`} afterLabel={`Experimental Plan ${active}`}
          note="Live comparison of temporary experiments. No changes are applied to your real schedule." />
      </>}
    </>}
  </section>;
}
