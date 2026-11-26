import Dropdown from '../components/Dropdown.jsx';
import { responseErrorMessage } from '../utils/apiErrors.js';
import Button from '../components/Button.jsx';
import { useCallback, useEffect, useState } from 'react';
import '../swaps/swaps.css';
import { meetingsFor } from '../swaps/ScheduleGrid.jsx';

// Requirements 40-42: slot-change requests for Advising Students.
async function call(path, options, onSessionExpired) {
  const response = await fetch(path, { credentials: 'include', ...options });
  if (response.status === 401) { onSessionExpired(); throw new Error('Your session has expired.'); }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(responseErrorMessage(response, result));
  return result;
}
const slotText = (slot) => (slot ? `Group ${slot.groupNumber}: ${meetingsFor(slot).map((m) => `${m.day} ${m.startTime}–${m.endTime} (${m.room})`).join(', ')}` : '—');
const types = ['lecture', 'tutorial', 'lab'];

export default function StudentSlotChangePage({ onBack, onSessionExpired }) {
  const [schedule, setSchedule] = useState(null), [requests, setRequests] = useState([]), [error, setError] = useState(''), [message, setMessage] = useState('');
  const [selection, setSelection] = useState(''), [note, setNote] = useState(''), [busy, setBusy] = useState(false), [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      setRequests((await call('/api/slot-change-requests/mine', {}, onSessionExpired)).requests);
      try { setSchedule((await call('/api/student-schedule/me/current', {}, onSessionExpired)).schedule); } catch { setSchedule(null); }
    } catch (failure) { setError(failure.message); } finally { setLoaded(true); }
  }, [onSessionExpired]);
  useEffect(() => { void load(); }, [load]);

  const ready = schedule?.status === 'ready_for_student_review';
  const options = ready ? schedule.courses.flatMap((course) => types.filter((type) => course[type]).map((type) => ({ key: `${course.course}|${type}`, course, type }))) : [];
  const chosen = options.find((option) => option.key === selection);

  async function send(path, body, success) {
    setBusy(true); setError(''); setMessage('');
    try { await call(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }, onSessionExpired); setMessage(success); setSelection(''); setNote(''); await load(); }
    catch (failure) { setError(failure.message); } finally { setBusy(false); }
  }

  return <section className="student-schedule-page">
    <div className="page-heading-row"><h1>Slot-change requests</h1><Button variant="quiet" type="button" onClick={onBack}>Back to overview</Button></div>
    {error && <p role="alert">{error}</p>}{message && <p role="status">{message}</p>}
    {!loaded ? <p className="page-loading-state" role="status">Loading…</p> : <>
      <h2>Request a change</h2>
      {!ready ? <p>You can request a slot change while your schedule is Ready for Student Review and before the advising deadline.</p> : <form className="slot-request-form" onSubmit={(event) => { event.preventDefault(); if (!chosen) return; void send('/api/slot-change-requests', { course: chosen.course.course, componentType: chosen.type, currentGroupNumber: chosen.course[chosen.type].groupNumber, preferenceNote: note }, 'Slot-change request submitted.'); }}>
        <label>Course component <Dropdown value={selection} onChange={(event) => setSelection(event.target.value)} required>
          <option value="">Select…</option>{options.map((option) => <option key={option.key} value={option.key}>{option.course.courseCode} — {option.type} — {slotText(option.course[option.type])}</option>)}</Dropdown></label>
        <label>Preference or reason (optional) <textarea maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} /></label>
        <Button variant="primary" type="submit" disabled={busy || !chosen}>Submit request</Button>
      </form>}
      <h2>My requests</h2>
      {!requests.length ? <p role="status">You have no slot-change requests.</p> : requests.map((request) => <article className="swap-card" key={String(request.id)}>
        <header><h3>{request.courseCode} — {request.componentType}</h3><span className="swap-status">{request.status}</span></header>
        <p>Current slot: {slotText(request.currentSlot)}</p>
        {request.preferenceNote && <p>Your note: {request.preferenceNote}</p>}
        <p>Submitted {new Date(request.submittedAt).toLocaleString()}</p>
        {request.response && <p>Response from {request.response.respondedByName} ({request.response.respondedByRole}) on {new Date(request.response.respondedAt).toLocaleString()}{request.response.note ? `: ${request.response.note}` : ''}{request.response.replacementSlot ? ` — new slot: ${slotText(request.response.replacementSlot)}` : ''}</p>}
        {request.status === 'pending' && <div className="swap-actions"><Button variant="danger-outline" type="button" disabled={busy} onClick={() => send(`/api/slot-change-requests/${request.id}/withdraw`, null, 'Request withdrawn.')}>Withdraw request</Button></div>}
      </article>)}
    </>}
  </section>;
}
