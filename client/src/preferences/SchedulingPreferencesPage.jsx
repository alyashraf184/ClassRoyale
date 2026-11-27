import Button from '../components/Button.jsx';
import IconButton from '../components/IconButton.jsx';
import Dropdown from '../components/Dropdown.jsx';
import { DragDropContext, Draggable, Droppable } from '@hello-pangea/dnd';
import { Menu } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import '../advising/advising.css';
import './preferences.css';
import LoadingState from '../components/LoadingState.jsx';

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

function PreferenceList({ items, isOpen, saving, reordering, editingKey, fieldErrors, onDragStart, onDragEnd, onEdit, onRemove }) {
  const canDrag = isOpen && !saving && items.length > 1;
  return (
    <DragDropContext onBeforeDragStart={onDragStart} onDragEnd={onDragEnd}>
      <Droppable droppableId="ranked-preferences">
        {(list) => <ol ref={list.innerRef} {...list.droppableProps} className="preferences-list preferences-sortable">
          {items.map((item, index) => {
            const error = fieldErrors[`items.${index}`];
            const label = summary(item);
            return <Draggable key={item.key} draggableId={item.key} index={index} isDragDisabled={!canDrag} disableInteractiveElementBlocking>
              {(row, state) => <li ref={row.innerRef} {...row.draggableProps} className={error ? 'has-error' : undefined}
                data-dragging={state.isDragging || undefined} data-dropping={state.isDropAnimating || undefined}>
                {isOpen && <button type="button" {...row.dragHandleProps} className="preference-drag-handle" disabled={!canDrag}
                  aria-label={`Reorder ${label}, priority ${index + 1}`} title="Drag to reorder">
                  <Menu size={20} aria-hidden="true" />
                </button>}
                <span className="preferences-rank" aria-hidden="true">{index + 1}</span>
                <div className="preferences-item-text">
                  <span className="preferences-item-type">{TYPE_LABELS[item.type]}</span>
                  <strong><span className="preferences-sr-only">Priority {index + 1}: </span>{label}</strong>
                  {error && <span className="advising-directory-error" role="alert">{error}</span>}
                </div>
                {isOpen && <>
                  <IconButton kind="edit" disabled={saving || reordering || (editingKey != null && editingKey !== item.key)}
                    label={`Edit “${label}”`} aria-controls="preference-editor" onClick={(event) => onEdit(item, event.currentTarget)} />
                  <IconButton kind="delete" disabled={saving || reordering} label={`Remove “${label}”`} onClick={() => onRemove(item)} />
                </>}
              </li>}
            </Draggable>;
          })}
          {list.placeholder}
        </ol>}
      </Droppable>
    </DragDropContext>
  );
}

export default function SchedulingPreferencesPage({ onBack, onSessionExpired }) {
  const [terms, setTerms] = useState([]);
  const [selectedTermId, setSelectedTermId] = useState('');
  const [detail, setDetail] = useState(null);
  const [items, setItems] = useState([]);
  const [note, setNote] = useState('');
  const [version, setVersion] = useState(0);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [newDraft, setNewDraft] = useState(emptyDraft);
  const [edit, setEdit] = useState(null);
  const editingKey = edit?.key;
  const draft = edit?.draft ?? newDraft;
  function setDraft(next) {
    if (edit) setEdit({ ...edit, draft: next });
    else setNewDraft(next);
  }
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [message, setMessage] = useState('');
  const [moved, setMoved] = useState('');
  const [reordering, setReordering] = useState(false);
  const heading = useRef(null);
  const editorHeading = useRef(null);
  const editButton = useRef(null);
  const editorForm = useRef(null);

  // Bring the editor into view, then focus its heading without a second scroll jump.
  function revealEditor() {
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    editorForm.current?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    editorHeading.current?.focus({ preventScroll: true });
  }

  // The preferences as last loaded or saved, to spot and discard unsaved changes.
  const [savedPreferences, setSavedPreferences] = useState(null);
  function applyPreferences(preferences) {
    setEdit(null);
    setSavedPreferences(preferences ?? null);
    setItems((preferences?.items ?? []).map(withKey));
    setNote(preferences?.note ?? '');
    setVersion(preferences?.version ?? 0);
    setUpdatedAt(preferences?.updatedAt ?? null);
  }

  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => { if (editingKey) revealEditor(); }, [editingKey]);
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
          setNewDraft(emptyDraft);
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
  const editingIndex = items.findIndex((item) => item.key === editingKey);
  const options = detail?.options ?? { days: [], offerings: [] };
  const draftOffering = options.offerings.find((offering) => offering.id === draft.courseOffering);
  const draftGroup = draftOffering?.groups.find((group) => `${group.groupType}|${group.groupNumber}` === draft.group);
  const draftReady = DAY_TYPES.includes(draft.type) ? Boolean(draft.day)
    : TIME_TYPES.includes(draft.type) ? Boolean(draft.startTime && draft.endTime && draft.startTime < draft.endTime)
      : Boolean(draftGroup);
  const atLimit = !edit && items.length >= MAX_ITEMS;

  const comparable = (list) => JSON.stringify(list.map(({ key: _key, ...item }) => item));
  const hasUnsavedChanges = comparable(items) !== comparable(savedPreferences?.items ?? [])
    || note !== (savedPreferences?.note ?? '');

  function discardChanges() {
    applyPreferences(savedPreferences);
    setFieldErrors({});
    setSaveError('');
    setMessage('Unsaved changes discarded.');
  }

  // Any edit makes earlier server messages stale, because they refer to list positions.
  function changeItems(update) {
    setItems(update);
    setFieldErrors({});
    setSaveError('');
    setMessage('');
  }

  function startEdit(item, button) {
    if (editingKey === item.key) {
      revealEditor();
      return;
    }
    editButton.current = button;
    setEdit({ key: item.key, draft: {
      type: item.type, day: item.day ?? '', startTime: item.startTime ?? '', endTime: item.endTime ?? '',
      courseOffering: item.courseOffering ?? '', group: item.groupType ? `${item.groupType}|${item.groupNumber}` : '',
    } });
  }

  function closeEdit() {
    setEdit(null);
    editButton.current?.focus();
    editButton.current = null;
  }

  function applyDraft(event) {
    event.preventDefault();
    if (!isOpen || saving || reordering || !draftReady || atLimit) return;
    const item = { type: draft.type, day: null, startTime: null, endTime: null, courseOffering: null, groupType: null, groupNumber: null, courseCode: null, courseName: null };
    if (DAY_TYPES.includes(draft.type)) item.day = draft.day;
    else if (TIME_TYPES.includes(draft.type)) Object.assign(item, { day: draft.day || null, startTime: draft.startTime, endTime: draft.endTime });
    else Object.assign(item, { courseOffering: draftOffering.id, groupType: draftGroup.groupType, groupNumber: draftGroup.groupNumber, courseCode: draftOffering.courseCode, courseName: draftOffering.courseName });
    if (edit) {
      changeItems((current) => current.map((entry) => entry.key === editingKey ? { ...entry, ...item } : entry));
      setMoved(`Updated ${summary(item)}.`);
      closeEdit();
    } else {
      changeItems((current) => [...current, withKey(item)]);
      setNewDraft({ ...emptyDraft, type: draft.type });
      setMoved(`Added as priority ${items.length + 1}.`);
    }
  }

  function finishReorder({ source, destination }) {
    setReordering(false);
    if (!destination || source.index === destination.index) return;
    changeItems((current) => {
      const next = [...current];
      const [item] = next.splice(source.index, 1);
      next.splice(destination.index, 0, item);
      return next;
    });
  }

  function removePreference(item) {
    if (reordering) return;
    if (item.key === editingKey) setEdit(null);
    changeItems((current) => current.filter((entry) => entry.key !== item.key));
    setMoved(`${summary(item)} removed.`);
  }

  async function save(event) {
    event.preventDefault();
    if (!isOpen || saving || reordering || edit || conflict) return;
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
          <h1 id="scheduling-preferences-title" tabIndex={-1} ref={heading}>Scheduling preferences</h1>
        </div>
        <div className="advising-directory-actions">
          <Button variant="quiet" type="button" disabled={loading || saving || reordering} onClick={() => setRefresh((value) => value + 1)}>Refresh</Button>
          <Button variant="quiet" type="button" disabled={saving} onClick={onBack}>Back to overview</Button>
        </div>
      </div>
      <p className="preferences-notice">Preferences help your advisor but are not guaranteed. They cannot override mandatory courses, prerequisites, published offerings, capacity, timetable-clash rules, credit-hour limits or approved extra-hour rules.</p>
      {terms.length > 0 && <p className="preferences-current-term"><span>Currently enrolled term</span><strong>{terms[0].name}</strong></p>}
      {loading ? <LoadingState label="Loading scheduling preferences" /> : error ? <div role="alert" className="advising-directory-error">
        <p>{error}</p><Button type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</Button>
      </div> : !detail ? <p>No current or upcoming term is available for scheduling preferences yet.</p> : <>
        <p className={`preferences-deadline ${isOpen ? 'is-open' : 'is-closed'}`} role="status">
          {isOpen ? `Open until ${deadlineLabel(detail.term.advisingDeadline)}, 23:59 (Cairo time)` : 'The advising deadline has passed — view only'}
        </p>

        <section className="advising-detail-section" aria-labelledby="preferences-list-heading">
          <h2 id="preferences-list-heading">Ranked preferences</h2>
          <p className="advising-filter-note">Priority 1 is your most important preference. {isOpen ? `You can list up to ${MAX_ITEMS}.` : ''}</p>
          {fieldErrors.items && <p className="advising-directory-error" role="alert">{fieldErrors.items}</p>}
          {items.length === 0 ? <p>{isOpen ? 'No preferences added yet.' : 'No preferences were submitted for this term.'}</p> :
            <PreferenceList items={items} isOpen={isOpen} saving={saving} reordering={reordering} editingKey={editingKey}
              fieldErrors={fieldErrors} onEdit={startEdit} onRemove={removePreference}
              onDragStart={() => setReordering(true)} onDragEnd={finishReorder} />}
          <p className="preferences-sr-only" role="status" aria-live="polite">{moved}</p>
        </section>

        {isOpen && <form id="preference-editor" ref={editorForm} className="advising-detail-section" aria-labelledby="preferences-add-heading" onSubmit={applyDraft}>
          <h2 id="preferences-add-heading" tabIndex={-1} ref={editorHeading}>{edit ? `Edit preference · Priority ${editingIndex + 1}` : 'Add preference'}</h2>
          <fieldset disabled={saving || reordering} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          <legend className="preferences-sr-only">Preference details</legend>
          <div className="preferences-add">
            <div className="advising-search-field">
              <label htmlFor="preference-type">Type</label>
              <Dropdown id="preference-type" value={draft.type} onChange={(event) => setDraft({ ...emptyDraft, type: event.target.value })}>
                {Object.entries(TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Dropdown>
            </div>
            {draft.type !== 'preferred_group' && <div className="advising-search-field">
              <label htmlFor="preference-day">Day</label>
              <Dropdown id="preference-day" value={draft.day} onChange={(event) => setDraft({ ...draft, day: event.target.value })}>
                <option value="">{TIME_TYPES.includes(draft.type) ? 'Any day' : 'Select a day'}</option>
                {options.days.map((day) => <option key={day} value={day}>{day}</option>)}
              </Dropdown>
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
                <Dropdown id="preference-course" value={draft.courseOffering} onChange={(event) => setDraft({ ...draft, courseOffering: event.target.value, group: '' })}>
                  <option value="">{options.offerings.length ? 'Select a course' : 'No published offerings yet'}</option>
                  {edit && draft.courseOffering && !draftOffering && <option value={draft.courseOffering} disabled>{items[editingIndex].courseCode || 'Previous offering'} (unavailable)</option>}
                  {options.offerings.map((offering) => <option key={offering.id} value={offering.id}>{offering.courseCode} — {offering.courseName}</option>)}
                </Dropdown>
              </div>
              <div className="advising-search-field">
                <label htmlFor="preference-group">Group</label>
                <Dropdown id="preference-group" value={draft.group} disabled={!draftOffering} onChange={(event) => setDraft({ ...draft, group: event.target.value })}>
                  <option value="">Select a group</option>
                  {edit && draft.group && !draftGroup && <option value={draft.group} disabled>{draft.group.replace('|', ' ')} (unavailable)</option>}
                  {(draftOffering?.groups ?? []).map((group) => <option key={`${group.groupType}|${group.groupNumber}`} value={`${group.groupType}|${group.groupNumber}`}>
                    {group.groupType} {group.groupNumber} · {group.day} {group.startTime}–{group.endTime}
                  </option>)}
                </Dropdown>
              </div>
            </>}
            <Button type="submit" disabled={!draftReady || atLimit || saving}>{edit ? 'Apply changes' : 'Add preference'}</Button>
            {edit && <Button variant="quiet" type="button" onClick={closeEdit}>Cancel</Button>}
          </div>
          {TIME_TYPES.includes(draft.type) && draft.startTime && draft.endTime && draft.startTime >= draft.endTime && <p className="advising-directory-error" role="alert">The start time must be before the end time.</p>}
          {atLimit && <p className="advising-filter-note">You have reached the limit of {MAX_ITEMS} preferences.</p>}
          </fieldset>
        </form>}

        <section className="advising-detail-section" aria-labelledby="preferences-note-heading">
          <h2 id="preferences-note-heading">Note <span className="preferences-optional">(optional)</span></h2>
          <div className="advising-search-field">
            <label htmlFor="preferences-note">Anything else your advisor should know</label>
            <textarea id="preferences-note" rows={4} maxLength={MAX_NOTE} value={note} readOnly={!isOpen || saving} aria-describedby="preferences-note-count"
              onChange={(event) => { setNote(event.target.value); setMessage(''); }} />
          </div>
          <p id="preferences-note-count" className="advising-filter-note">{note.length} / {MAX_NOTE} characters</p>
          {fieldErrors.note && <p className="advising-directory-error" role="alert">{fieldErrors.note}</p>}
        </section>

        <form className="preferences-save" onSubmit={save}>
          {isOpen && <Button variant="primary" type="submit" disabled={saving || reordering || Boolean(edit) || conflict}>{saving ? 'Saving…' : 'Save preferences'}</Button>}
          {isOpen && hasUnsavedChanges && <Button variant="quiet" type="button" disabled={saving || reordering} onClick={discardChanges}>Discard changes</Button>}
          {saveError && <div role="alert" className="advising-directory-error">
            <p>{saveError}</p>
            {conflict && <Button variant="quiet" type="button" onClick={() => setRefresh((value) => value + 1)}>Reload preferences</Button>}
          </div>}
          {message && <p className="admin-notice" role="status">{message}</p>}
          <p className="advising-filter-note">{updatedAt ? `Last updated: ${new Date(updatedAt).toLocaleString()}` : 'Not saved yet.'}</p>
        </form>
      </>}
    </section>
  );
}
