import Dropdown from './components/Dropdown.jsx';
import { useEffect, useState } from 'react';
const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export default function SwapDestinationsPage({ onBack, onSessionExpired }) {
  const [data, setData] = useState(null), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState(''), [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true); setError('');
      try {
        const response = await fetch('/api/student-schedule/me/swap-destinations', { credentials: 'include', signal: controller.signal });
        if (response.status === 401) { onSessionExpired(); return; }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Unable to load destinations.');
        if (!controller.signal.aborted) setData(result);
      } catch (failure) { if (!controller.signal.aborted) setError(failure.message); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load(); return () => controller.abort();
  }, [refresh]);
  const selected = data?.destinations.find((group) => String(group.id) === selectedId) || data?.destinations[0];
  const slots = selected?.courses.flatMap((course) => ['lecture', 'tutorial', 'lab'].filter((type) => course[type]).flatMap((type) => (course[type].meetings?.length ? course[type].meetings : [course[type]]).map((m) => ({ ...m, groupNumber: course[type].groupNumber, type, courseCode: course.courseCode, courseName: course.courseName })))) || [];
  return <section className="student-schedule-page">
    <div className="page-heading-row"><h1>Eligible swap destination groups</h1><button type="button" onClick={onBack}>Back to overview</button></div>
    <p>Groups in your term with exactly the same registered subjects.</p>
    {loading ? <p role="status">Loading destination schedules…</p> : error ? <div role="alert"><p>{error}</p><button onClick={() => setRefresh((value) => value + 1)}>Try again</button></div> : <>
      <p>{data.term.name}</p>
      {!selected ? <p role="status">No eligible destination groups are available.</p> : <>
        <label>Destination group <Dropdown value={String(selected.id)} onChange={(event) => setSelectedId(event.target.value)}>{data.destinations.map((group) => <option key={String(group.id)} value={String(group.id)}>Group {group.groupNumber}</option>)}</Dropdown></label>
        <h2>Group {selected.groupNumber} — complete weekly schedule</h2>
        <div className="weekly-grid">{days.map((day) => <section className="weekly-day" key={day}><h3>{day}</h3>
          {slots.filter((slot) => slot.day === day).sort((a, b) => a.startTime.localeCompare(b.startTime)).map((slot) => <article className="weekly-slot" key={`${slot.courseCode}-${slot.type}-${slot.startTime}`}><strong>{slot.courseCode}</strong><span>{slot.courseName}</span><span>{slot.type} · {slot.groupNumber}</span><span>{slot.startTime}–{slot.endTime}</span><span>{slot.room}</span></article>)}
          {!slots.some((slot) => slot.day === day) && <p className="day-off">Day off</p>}
        </section>)}</div>
      </>}
    </>}
  </section>;
}
