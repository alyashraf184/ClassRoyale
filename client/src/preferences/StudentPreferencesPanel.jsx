import { useEffect, useRef, useState } from 'react';
import '../advising/advising.css';
import './preferences.css';
<<<<<<< HEAD
import { selectPreferenceTermId } from './preferenceTermSelection.js';
=======
>>>>>>> origin/main

const TYPE_LABELS = {
  prefer_day: 'Preferred day',
  avoid_day: 'Avoided day',
  prefer_time_range: 'Preferred time',
  avoid_time_range: 'Avoided time',
  preferred_group: 'Preferred group',
  day_off: 'Day off',
};
const TIME_TYPES = ['prefer_time_range', 'avoid_time_range'];

function cairoTime(value, options) {
  if (!value) return 'Not recorded';
  return new Intl.DateTimeFormat(undefined, { timeZone: 'Africa/Cairo', ...options }).format(new Date(value));
}

function describe(item) {
  if (TIME_TYPES.includes(item.type)) return `${item.startTime}–${item.endTime} on ${item.day || 'any day'}`;
  if (item.type === 'preferred_group') return `${item.courseCode || 'Course'} · ${item.groupType} ${item.groupNumber}${item.courseName ? ` (${item.courseName})` : ''}`;
  return item.day;
}

// Requirement 58: a READ-ONLY view of one advising student's scheduling preferences for
// Advisors and Coordinators. It has no edit controls and never writes anything. A
// draft-schedule editor can embed it with <StudentPreferencesPanel studentId={...}
// initialTermId={...} onSessionExpired={...} /> next to the schedule being built.
export default function StudentPreferencesPanel({ studentId, initialTermId, onSessionExpired, onBack, backLabel = 'Back' }) {
  const [terms, setTerms] = useState([]);
<<<<<<< HEAD
  const [selection, setSelection] = useState({ studentId, termId: '' });
  const selectedTermId = selection.studentId === studentId ? selection.termId : '';
=======
  const [selectedTermId, setSelectedTermId] = useState(initialTermId || '');
>>>>>>> origin/main
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const heading = useRef(null);

  useEffect(() => { if (onBack) heading.current?.focus(); }, [studentId]);
  useEffect(() => {
    const controller = new AbortController();
    const base = `/api/scheduling-preferences/students/${encodeURIComponent(studentId)}/terms`;
    async function load() {
      setLoading(true);
      setError('');
<<<<<<< HEAD
      setDetail(null);
      setTerms([]);
=======
>>>>>>> origin/main
      try {
        const listResponse = await fetch(base, { credentials: 'include', signal: controller.signal });
        if (listResponse.status === 401) { onSessionExpired(); return; }
        const list = await listResponse.json();
        if (!listResponse.ok) throw new Error(list.error || 'Unable to load scheduling preferences.');
        // Default: the most recently updated preferences, otherwise the term open for advising.
<<<<<<< HEAD
        const termId = selectPreferenceTermId(list.terms, initialTermId, selectedTermId);
        let loaded = null;
        if (termId) {
          const response = await fetch(`${base}/${encodeURIComponent(termId)}`, { credentials: 'include', signal: controller.signal });
=======
        const latest = list.terms.filter((entry) => entry.hasPreferences).sort((left, right) => new Date(right.updatedAt) - new Date(left.updatedAt))[0];
        const term = list.terms.find((entry) => entry.id === selectedTermId) || latest || list.terms.find((entry) => entry.isOpen) || list.terms[0];
        let loaded = null;
        if (term) {
          const response = await fetch(`${base}/${encodeURIComponent(term.id)}`, { credentials: 'include', signal: controller.signal });
>>>>>>> origin/main
          if (response.status === 401) { onSessionExpired(); return; }
          loaded = await response.json();
          if (!response.ok) throw new Error(loaded.error || 'Unable to load scheduling preferences.');
        }
        if (!controller.signal.aborted) {
          setTerms(list.terms);
          setDetail(loaded);
        }
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
<<<<<<< HEAD
  }, [studentId, initialTermId, selectedTermId, refresh]);
=======
  }, [studentId, selectedTermId, refresh]);
>>>>>>> origin/main

  const student = detail?.student;
  const preferences = detail?.preferences;
  return (
    <section className="advising-students-page staff-preferences-panel" aria-labelledby="staff-preferences-title">
      <div className="advising-directory-heading">
        <div>
          <p className="eyebrow">SCHEDULING PREFERENCES</p>
          <h1 id="staff-preferences-title" tabIndex={-1} ref={heading}>{student?.fullName || 'Scheduling preferences'}</h1>
          {student && <p className="advising-directory-intro">{[student.studentId || 'Student ID not provided', student.major || 'Major not provided'].join(' · ')}</p>}
        </div>
        <div className="advising-directory-actions">
          <button className="text-button" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh</button>
          {onBack && <button className="text-button" type="button" onClick={onBack}>{backLabel}</button>}
        </div>
      </div>
      <p className="preferences-notice">Satisfy these preferences only when feasible. Mandatory courses, prerequisites, published offerings, capacity, timetable-clash rules, credit-hour limits and approved extra-hour rules always take priority.</p>
<<<<<<< HEAD
      {!initialTermId && terms.length > 0 && <div className="advising-search-field preferences-term-picker">
        <label htmlFor="staff-preferences-term">Term</label>
        <select id="staff-preferences-term" value={detail?.term.id || selectedTermId} disabled={loading} onChange={(event) => setSelection({ studentId, termId: event.target.value })}>
=======
      {terms.length > 0 && <div className="advising-search-field preferences-term-picker">
        <label htmlFor="staff-preferences-term">Term</label>
        <select id="staff-preferences-term" value={detail?.term.id || selectedTermId} disabled={loading} onChange={(event) => setSelectedTermId(event.target.value)}>
>>>>>>> origin/main
          {terms.map((term) => <option key={term.id} value={term.id}>{term.name}{term.hasPreferences ? ' — submitted' : ' — none submitted'}</option>)}
        </select>
      </div>}
      {loading ? <p role="status">Loading scheduling preferences…</p> : error ? <div role="alert" className="advising-directory-error">
        <p>{error}</p><button className="text-button" type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</button>
      </div> : !detail ? <p>No term is available yet. You can still create this student's schedule.</p> : <>
        <section className="advising-detail-section" aria-labelledby="staff-preferences-term-heading">
          <h2 id="staff-preferences-term-heading">{detail.term.name}</h2>
          {!preferences ? <p>This student has not submitted scheduling preferences for {detail.term.name}. You can still create their schedule.</p> : <>
            <dl className="profile-grid">
              <div><dt>Submitted</dt><dd>{cairoTime(preferences.submittedAt, { dateStyle: 'long' })}</dd></div>
              <div><dt>Last updated</dt><dd>{cairoTime(preferences.updatedAt, { dateStyle: 'long', timeStyle: 'short' })} (Cairo time)</dd></div>
              <div><dt>Student can still change them</dt><dd>{detail.isOpen ? 'Yes, until the advising deadline' : 'No, the advising deadline has passed'}</dd></div>
            </dl>
            {preferences.items.length === 0 ? <p>No ranked preferences; the student left only a note.</p> : <ol className="preferences-list" aria-label="Preferences in priority order, 1 is the highest">
              {preferences.items.map((item) => <li key={`${item.rank}-${item.type}`}>
                <span className="preferences-rank" aria-hidden="true">{item.rank}</span>
                <div className="preferences-item-text">
                  <span className="preferences-item-type">{TYPE_LABELS[item.type] || item.type}</span>
                  <strong><span className="preferences-sr-only">Priority {item.rank}: </span>{describe(item)}</strong>
                </div>
                {item.type === 'preferred_group' && item.currentlyAvailable === false && <span className="status-badge preferences-unavailable">No longer available</span>}
              </li>)}
            </ol>}
          </>}
        </section>
        {preferences?.note && <section className="advising-detail-section" aria-labelledby="staff-preferences-note-heading">
          <h2 id="staff-preferences-note-heading">Student's note</h2>
          <p className="preferences-note-text">{preferences.note}</p>
        </section>}
      </>}
    </section>
  );
}
