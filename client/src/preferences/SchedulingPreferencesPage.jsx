import { useEffect, useRef, useState } from 'react';
import '../advising/advising.css';
import './preferences.css';

const TYPE_LABELS = {
  prefer_day: 'Preferred day',
  avoid_day: 'Avoided day',
  prefer_time_range: 'Preferred time range',
  avoid_time_range: 'Avoided time range',
  preferred_group: 'Preferred group',
  day_off: 'Desired day off',
};
const DAY_TYPES = ['prefer_day', 'avoid_day', 'day_off'];
const TIME_TYPES = ['prefer_time_range', 'avoid_time_range'];
const MAX_ITEMS = 20;
const MAX_NOTE = 500;
const emptyDraft = { type: 'prefer_day', day: '', startTime: '', endTime: '', courseOffering: '', group: '' };

// Term dates are date-only values stored as UTC midnight.
function deadlineLabel(value) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(value));
}

function summary(item) {
  const range = `${item.startTime}–${item.endTime} on ${item.day || 'any day'}`;
  if (item.type === 'prefer_day') return `Prefer ${item.day}`;
  if (item.type === 'avoid_day') return `Avoid ${item.day}`;
  if (item.type === 'day_off') return `Day off on ${item.day}`;
  if (item.type === 'prefer_time_range') return `Prefer ${range}`;
  if (item.type === 'avoid_time_range') return `Avoid ${range}`;
  return `${item.courseCode || 'Course'} · ${item.groupType} ${item.groupNumber}${item.courseName ? ` (${item.courseName})` : ''}`;
}

let nextKey = 0;
const withKey = (item) => ({ ...item, key: `preference-${nextKey += 1}` });

export default function SchedulingPreferencesPage({ onBack, onSessionExpired }) {
  const [terms, setTerms] = useState([]);
  const [selectedTermId, setSelectedTermId] = useState('');
  const [detail, setDetail] = useState(null);
  const [items, setItems] = useState([]);
  const [note, setNote] = useState('');
  const [version, setVersion] = useState(0);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [draft, setDraft] = useState(emptyDraft);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [message, setMessage] = useState('');
  const [moved, setMoved] = useState('');
  const heading = useRef(null);

  function applyPreferences(preferences) {
    setItems((preferences?.items ?? []).map(withKey));
    setNote(preferences?.note ?? '');
    setVersion(preferences?.version ?? 0);
    setUpdatedAt(preferences?.updatedAt ?? null);
  }

  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError('');
      setSaveError('');
      setConflict(false);
      setFieldErrors({});
      setMessage('');
      try {
        const listResponse = await fetch('/api/scheduling-preferences/me/terms', { credentials: 'include', signal: controller.signal });
        if (listResponse.status === 401) { onSessionExpired(); return; }
        const list = await listResponse.json();
        if (!listResponse.ok) throw new Error(list.error || 'Unable to load terms.');
        // Default to the term that is still open for advising, otherwise the newest one.
        const term = list.terms.find((entry) => entry.id === selectedTermId) || list.terms.find((entry) => entry.isOpen) || list.terms[0];
        let loaded = null;
        if (term) {
          const response = await fetch(`/api/scheduling-preferences/me/terms/${encodeURIComponent(term.id)}`, { credentials: 'include', signal: controller.signal });
          if (response.status === 401) { onSessionExpired(); return; }
          loaded = await response.json();
          if (!response.ok) throw new Error(loaded.error || 'Unable to load scheduling preferences.');
        }
        if (!controller.signal.aborted) {
          setTerms(list.terms);
          setDetail(loaded);
          applyPreferences(loaded?.preferences);
          setDraft(emptyDraft);
        }
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [selectedTermId, refresh]);

  const isOpen = Boolean(detail?.isOpen);
  const options = detail?.options ?? { days: [], offerings: [] };
  const draftOffering = options.offerings.find((offering) => offering.id === draft.courseOffering);
  const draftGroup = draftOffering?.groups.find((group) => `${group.groupType}|${group.groupNumber}` === draft.group);
  const draftReady = DAY_TYPES.includes(draft.type) ? Boolean(draft.day)
    : TIME_TYPES.includes(draft.type) ? Boolean(draft.startTime && draft.endTime && draft.startTime < draft.endTime)
      : Boolean(draftGroup);

  // Any edit makes earlier server messages stale, because they refer to list positions.
  function changeItems(update) {
    setItems(update);
    setFieldErrors({});
    setSaveError('');
    setMessage('');
  }

  function addPreference(event) {
    event.preventDefault();
<<<<<<< HEAD
    if (!isOpen || saving || !draftReady || items.length >= MAX_ITEMS) return;
=======
    if (!draftReady || items.length >= MAX_ITEMS) return;
>>>>>>> origin/main
    const item = { type: draft.type, day: null, startTime: null, endTime: null, courseOffering: null, groupType: null, groupNumber: null, courseCode: null, courseName: null };
    if (DAY_TYPES.includes(draft.type)) item.day = draft.day;
    else if (TIME_TYPES.includes(draft.type)) Object.assign(item, { day: draft.day || null, startTime: draft.startTime, endTime: draft.endTime });
    else Object.assign(item, { courseOffering: draftOffering.id, groupType: draftGroup.groupType, groupNumber: draftGroup.groupNumber, courseCode: draftOffering.courseCode, courseName: draftOffering.courseName });
    changeItems((current) => [...current, withKey(item)]);
    setDraft({ ...emptyDraft, type: draft.type });
    setMoved(`Added as priority ${items.length + 1}.`);
  }

  function move(index, offset) {
    const target = index + offset;
    if (target < 0 || target >= items.length) return;
    changeItems((current) => {
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
    setMoved(`${summary(items[index])} moved to priority ${target + 1}.`);
  }

  async function save(event) {
    event.preventDefault();
<<<<<<< HEAD
    if (!isOpen || saving || conflict) return;
=======
>>>>>>> origin/main
    setSaving(true);
    setSaveError('');
    setConflict(false);
    setFieldErrors({});
    setMessage('');
    try {
      const response = await fetch(`/api/scheduling-preferences/me/terms/${encodeURIComponent(detail.term.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          items: items.map(({ key: _key, ...item }, index) => ({ ...item, rank: index + 1 })),
          note,
          expectedVersion: version,
        }),
      });
      if (response.status === 401) { onSessionExpired(); return; }
      const result = await response.json();
      if (!response.ok) {
        setConflict(response.status === 409);
        setFieldErrors(result.fieldErrors ?? {});
        throw new Error(result.error || 'Unable to save your scheduling preferences.');
      }
      applyPreferences(result.preferences);
      setTerms((current) => current.map((term) => term.id === detail.term.id ? { ...term, hasPreferences: Boolean(result.preferences.items.length || result.preferences.note) } : term));
      setMessage(result.message || 'Your scheduling preferences were saved.');
    } catch (failure) {
      setSaveError(failure.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="advising-students-page scheduling-preferences-page" aria-labelledby="scheduling-preferences-title">
      <div className="advising-directory-heading">
        <div>
          <p className="eyebrow">ADVISING</p>
          <h1 id="scheduling-preferences-title" tabIndex={-1} ref={heading}>Scheduling preferences</h1>
        </div>
        <div className="advising-directory-actions">
          <button className="text-button" type="button" disabled={loading || saving} onClick={() => setRefresh((value) => value + 1)}>Refresh</button>
<<<<<<< HEAD
          <button className="text-button" type="button" disabled={saving} onClick={onBack}>Back to overview</button>
=======
          <button className="text-button" type="button" onClick={onBack}>Back to overview</button>
>>>>>>> origin/main
        </div>
      </div>
      <p className="preferences-notice">Preferences help your advisor but are not guaranteed. They cannot override mandatory courses, prerequisites, published offerings, capacity, timetable-clash rules, credit-hour limits or approved extra-hour rules.</p>
      {terms.length > 0 && <div className="advising-search-field preferences-term-picker">
        <label htmlFor="preferences-term">Term</label>
        <select id="preferences-term" value={detail?.term.id || selectedTermId} disabled={loading || saving} onChange={(event) => setSelectedTermId(event.target.value)}>
          {terms.map((term) => <option key={term.id} value={term.id}>{term.name}{term.isOpen ? '' : ' (closed)'}{term.hasPreferences ? ' — saved' : ''}</option>)}
        </select>
      </div>}
      {loading ? <p role="status">Loading scheduling preferences…</p> : error ? <div role="alert" className="advising-directory-error">
        <p>{error}</p><button className="text-button" type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</button>
      </div> : !detail ? <p>No current or upcoming term is available for scheduling preferences yet.</p> : <form onSubmit={save} noValidate>
        <p className={`preferences-deadline ${isOpen ? 'is-open' : 'is-closed'}`} role="status">
          {isOpen ? `Open until ${deadlineLabel(detail.term.advisingDeadline)}, 23:59 (Cairo time)` : 'The advising deadline has passed — view only'}
        </p>

        <section className="advising-detail-section" aria-labelledby="preferences-list-heading">
          <h2 id="preferences-list-heading">Ranked preferences</h2>
          <p className="advising-filter-note">Priority 1 is your most important preference. {isOpen ? `You can list up to ${MAX_ITEMS}.` : ''}</p>
          {fieldErrors.items && <p className="advising-directory-error" role="alert">{fieldErrors.items}</p>}
          {items.length === 0 ? <p>{isOpen ? 'No preferences added yet.' : 'No preferences were submitted for this term.'}</p> : <ol className="preferences-list">
            {items.map((item, index) => <li key={item.key} className={fieldErrors[`items.${index}`] ? 'has-error' : ''}>
              <span className="preferences-rank" aria-hidden="true">{index + 1}</span>
              <div className="preferences-item-text">
                <span className="preferences-item-type">{TYPE_LABELS[item.type]}</span>
                <strong><span className="preferences-sr-only">Priority {index + 1}: </span>{summary(item)}</strong>
                {fieldErrors[`items.${index}`] && <span className="advising-directory-error" role="alert">{fieldErrors[`items.${index}`]}</span>}
              </div>
              {isOpen && <div className="preferences-item-actions">
                <button className="advising-detail-button" type="button" disabled={index === 0 || saving} aria-label={`Move “${summary(item)}” up to priority ${index}`} onClick={() => move(index, -1)}>Move up</button>
                <button className="advising-detail-button" type="button" disabled={index === items.length - 1 || saving} aria-label={`Move “${summary(item)}” down to priority ${index + 2}`} onClick={() => move(index, 1)}>Move down</button>
                <button className="advising-detail-button" type="button" disabled={saving} aria-label={`Remove “${summary(item)}”`} onClick={() => { changeItems((current) => current.filter((entry) => entry.key !== item.key)); setMoved(`${summary(item)} removed.`); }}>Remove</button>
              </div>}
            </li>)}
          </ol>}
          <p className="preferences-sr-only" role="status" aria-live="polite">{moved}</p>
        </section>

        {isOpen && <section className="advising-detail-section" aria-labelledby="preferences-add-heading">
          <h2 id="preferences-add-heading">Add preference</h2>
<<<<<<< HEAD
          <fieldset disabled={saving} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          <legend className="preferences-sr-only">New scheduling preference</legend>
=======
>>>>>>> origin/main
          <div className="preferences-add">
            <div className="advising-search-field">
              <label htmlFor="preference-type">Type</label>
              <select id="preference-type" value={draft.type} onChange={(event) => setDraft({ ...emptyDraft, type: event.target.value })}>
                {Object.entries(TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
            {draft.type !== 'preferred_group' && <div className="advising-search-field">
              <label htmlFor="preference-day">Day</label>
              <select id="preference-day" value={draft.day} onChange={(event) => setDraft({ ...draft, day: event.target.value })}>
                <option value="">{TIME_TYPES.includes(draft.type) ? 'Any day' : 'Select a day'}</option>
                {options.days.map((day) => <option key={day} value={day}>{day}</option>)}
              </select>
            </div>}
            {TIME_TYPES.includes(draft.type) && <>
              <div className="advising-search-field">
                <label htmlFor="preference-start">From</label>
                <input id="preference-start" type="time" value={draft.startTime} onChange={(event) => setDraft({ ...draft, startTime: event.target.value })} />
              </div>
              <div className="advising-search-field">
                <label htmlFor="preference-end">To</label>
                <input id="preference-end" type="time" value={draft.endTime} onChange={(event) => setDraft({ ...draft, endTime: event.target.value })} />
              </div>
            </>}
            {draft.type === 'preferred_group' && <>
              <div className="advising-search-field">
                <label htmlFor="preference-course">Course</label>
                <select id="preference-course" value={draft.courseOffering} onChange={(event) => setDraft({ ...draft, courseOffering: event.target.value, group: '' })}>
                  <option value="">{options.offerings.length ? 'Select a course' : 'No published offerings yet'}</option>
                  {options.offerings.map((offering) => <option key={offering.id} value={offering.id}>{offering.courseCode} — {offering.courseName}</option>)}
                </select>
              </div>
              <div className="advising-search-field">
                <label htmlFor="preference-group">Group</label>
                <select id="preference-group" value={draft.group} disabled={!draftOffering} onChange={(event) => setDraft({ ...draft, group: event.target.value })}>
                  <option value="">Select a group</option>
                  {(draftOffering?.groups ?? []).map((group) => <option key={`${group.groupType}|${group.groupNumber}`} value={`${group.groupType}|${group.groupNumber}`}>
                    {group.groupType} {group.groupNumber} · {group.day} {group.startTime}–{group.endTime}
                  </option>)}
                </select>
              </div>
            </>}
            <button className="advising-search-button" type="button" disabled={!draftReady || items.length >= MAX_ITEMS || saving} onClick={addPreference}>Add preference</button>
          </div>
          {TIME_TYPES.includes(draft.type) && draft.startTime && draft.endTime && draft.startTime >= draft.endTime && <p className="advising-directory-error" role="alert">The start time must be before the end time.</p>}
          {items.length >= MAX_ITEMS && <p className="advising-filter-note">You have reached the limit of {MAX_ITEMS} preferences.</p>}
<<<<<<< HEAD
          </fieldset>
=======
>>>>>>> origin/main
        </section>}

        <section className="advising-detail-section" aria-labelledby="preferences-note-heading">
          <h2 id="preferences-note-heading">Note <span className="preferences-optional">(optional)</span></h2>
          <div className="advising-search-field">
            <label htmlFor="preferences-note">Anything else your advisor should know</label>
<<<<<<< HEAD
            <textarea id="preferences-note" rows={4} maxLength={MAX_NOTE} value={note} readOnly={!isOpen || saving} aria-describedby="preferences-note-count"
=======
            <textarea id="preferences-note" rows={4} maxLength={MAX_NOTE} value={note} readOnly={!isOpen} aria-describedby="preferences-note-count"
>>>>>>> origin/main
              onChange={(event) => { setNote(event.target.value); setMessage(''); }} />
          </div>
          <p id="preferences-note-count" className="advising-filter-note">{note.length} / {MAX_NOTE} characters</p>
          {fieldErrors.note && <p className="advising-directory-error" role="alert">{fieldErrors.note}</p>}
        </section>

        <div className="preferences-save">
          {isOpen && <button className="advising-search-button" type="submit" disabled={saving || conflict}>{saving ? 'Saving…' : 'Save preferences'}</button>}
          {saveError && <div role="alert" className="advising-directory-error">
            <p>{saveError}</p>
            {conflict && <button className="text-button" type="button" onClick={() => setRefresh((value) => value + 1)}>Reload preferences</button>}
          </div>}
          {message && <p className="admin-notice" role="status">{message}</p>}
          <p className="advising-filter-note">{updatedAt ? `Last updated: ${new Date(updatedAt).toLocaleString()}` : 'Not saved yet.'}</p>
        </div>
      </form>}
    </section>
  );
}
