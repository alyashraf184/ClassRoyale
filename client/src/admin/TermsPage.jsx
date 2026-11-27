import useNavigationState from '../hooks/useNavigationState.js';
import { responseErrorMessage, withReason } from '../utils/apiErrors.js';
import { cycleNote, isOnCycle } from '../utils/semester.js';
import { Change, useConfirm } from '../components/ConfirmDialog.jsx';
import { CalendarClock, Copy } from 'lucide-react';
import Button from '../components/Button.jsx';
import IconButton from '../components/IconButton.jsx';
import Dropdown from '../components/Dropdown.jsx';
import { useEffect, useState } from 'react';
import LoadingState from '../components/LoadingState.jsx';

const SEASONS = ['Winter', 'Spring', 'Summer'];
const DATE_FIELDS = [
  ['termStart', 'Term start'],
  ['termEnd', 'Term end'],
  ['teachingStart', 'Teaching start'],
  ['teachingEnd', 'Teaching end'],
  ['advisingDeadline', 'Advising deadline'],
  ['swapDeadline', 'Whole-schedule swap deadline'],
];

const MAJORS = ['CSEN', 'DMET'];
const SEMESTERS = Array.from({ length: 10 }, (_, index) => index + 1);
// Form state is { CSEN: { 1: '3', … }, DMET: { … } }; blank means the semester has no groups.
const studyGroupForm = (studyGroups = []) => Object.fromEntries(MAJORS.map((major) => [major,
  Object.fromEntries(SEMESTERS.map((semester) => [semester,
    String(studyGroups.find((entry) => entry.major === major && entry.semester === semester)?.count ?? '')]))]));
const studyGroupPayload = (form) => MAJORS.flatMap((major) => SEMESTERS.map((semester) => ({
  major, semester, count: form[major][semester] === '' ? 0 : Number(form[major][semester]),
})));

const emptyForm = {
  season: 'Winter',
  year: String(new Date().getFullYear()),
  termStart: '',
  termEnd: '',
  teachingStart: '',
  teachingEnd: '',
  advisingDeadline: '',
  swapDeadline: '',
  studyGroups: studyGroupForm(),
};

function formatDay(value) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value));
}

export default function TermsPage({ onSessionExpired, onNavigate }) {
  const [terms, setTerms] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [isCreating, setIsCreating] = useNavigationState(false);
  const [editingTerm, setEditingTerm] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState('');

  async function loadTerms() {
    setIsLoading(true);
    setLoadError('');
    try {
      const response = await fetch('/api/terms', { credentials: 'include' });
      if (response.status === 401) return onSessionExpired();
      const result = await response.json();
      if (!response.ok) throw new Error(responseErrorMessage(response, result));
      setTerms(result.terms);
    } catch (failure) {
      setLoadError(withReason('Terms could not be loaded', failure));
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => { void loadTerms(); }, []);

  function openForm(term = null) {
    setEditingTerm(term);
    setForm(term
      ? {
        season: term.season,
        year: String(term.year),
        ...Object.fromEntries(DATE_FIELDS.map(([field]) => [field, term[field].slice(0, 10)])),
        studyGroups: studyGroupForm(term.studyGroups),
      }
      : emptyForm);
    setFieldErrors({});
    setFormError('');
    setNotice('');
    setIsCreating(true);
  }

  function setField(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  }

  const [confirmDialog, askConfirm] = useConfirm();

  // Deadlines apply immediately, so changed dates are shown before saving.
  function requestSave(event) {
    event.preventDefault();
    const changed = editingTerm
      ? DATE_FIELDS.filter(([field]) => form[field] && editingTerm[field]?.slice(0, 10) !== form[field])
      : [];
    if (!changed.length) { void handleSubmit(); return; }
    askConfirm({
      tone: 'caution', icon: CalendarClock, eyebrow: 'Change term dates',
      title: `Change ${changed.length} date${changed.length === 1 ? '' : 's'} for ${editingTerm.name}?`,
      details: changed.map(([field, label]) => [label, <Change from={formatDay(editingTerm[field])} to={formatDay(form[field])} />]),
      effects: [
        ['note', 'The new dates apply immediately: actions past a deadline are blocked, and moving a deadline later reopens them.'],
        ['note', 'Students and staff see the new deadlines straight away.'],
      ],
      confirmLabel: 'Save dates',
    }, () => handleSubmit());
  }

  // A semester can hold study groups if the season runs it, or if this term already had them.
  function cycleAllowed(major, semester) {
    if (isOnCycle(form.season, semester)) return true;
    return Boolean(editingTerm && editingTerm.season === form.season
      && editingTerm.studyGroups?.some((entry) => entry.major === major && entry.semester === semester && entry.count > 0));
  }

  async function handleSubmit(event) {
    event?.preventDefault();
    setFormError('');
    setFieldErrors({});
    setIsSaving(true);
    try {
      const response = await fetch(editingTerm ? `/api/terms/${editingTerm._id}` : '/api/terms', {
        method: editingTerm ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ ...form, studyGroups: studyGroupPayload(form.studyGroups).map((entry) => (
          cycleAllowed(entry.major, entry.semester) ? entry : { ...entry, count: 0 })) }),
      });
      if (response.status === 401) return onSessionExpired();
      const result = await response.json();
      if (!response.ok) {
        setFormError(result.error ?? `The term could not be ${editingTerm ? 'updated' : 'created'}.`);
        setFieldErrors(result.fieldErrors ?? {});
        return;
      }
      setIsCreating(false);
      setNotice(`${result.term.name} was ${editingTerm ? 'updated' : 'created'}.`);
      await loadTerms();
    } catch (failure) {
      setFormError(withReason('The term could not be saved', failure));
    } finally {
      setIsSaving(false);
    }
  }

  if (isCreating) {
    return (
      <div className="admin-panel">
        <div className="admin-panel-heading">
          <h2>{editingTerm ? `Edit ${editingTerm.name}` : 'New academic term'}</h2>
          <Button variant="quiet" type="button" onClick={() => setIsCreating(false)}>
            Cancel and go back to terms
          </Button>
        </div>
        <form className="admin-form" onSubmit={requestSave} noValidate>
          {confirmDialog}
          {formError && <p className="form-error" role="alert">{formError}</p>}
          <div className="admin-form-grid">
            <div className="admin-field">
              <label htmlFor="term-season">Season</label>
              <Dropdown id="term-season" value={form.season} onChange={(e) => setField('season', e.target.value)}>
                {SEASONS.map((season) => <option key={season}>{season}</option>)}
              </Dropdown>
              {fieldErrors.season && <p className="field-error">{fieldErrors.season}</p>}
            </div>
            <div className="admin-field">
              <label htmlFor="term-year">Year</label>
              <input
                id="term-year"
                type="number"
                min="2000"
                max="2100"
                value={form.year}
                onChange={(e) => setField('year', e.target.value)}
              />
              {fieldErrors.year && <p className="field-error">{fieldErrors.year}</p>}
            </div>
            {DATE_FIELDS.map(([field, label]) => (
              <div className="admin-field" key={field}>
                <label htmlFor={`term-${field}`}>{label}</label>
                <input
                  id={`term-${field}`}
                  type="date"
                  value={form[field]}
                  onChange={(e) => setField(field, e.target.value)}
                />
                {fieldErrors[field] && <p className="field-error">{fieldErrors[field]}</p>}
              </div>
            ))}
          </div>
          <fieldset className="term-study-groups">
            <legend>Study groups</legend>
            <p>How many study groups (cohorts of normal students) each major's semester has this term. Coordinators can only create standard schedule templates and assign students within these groups. Leave a semester blank if it has none.</p>
            <p className="term-cycle-note">{cycleNote(form.season)} Other semesters are off-cycle and can't have study groups.</p>
            <div className="admin-table-wrap">
              <table className="admin-table term-study-group-table">
                <thead>
                  <tr>
                    <th scope="col">Major</th>
                    {SEMESTERS.map((semester) => <th scope="col" key={semester}>Sem {semester}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {MAJORS.map((major) => (
                    <tr key={major}>
                      <th scope="row">{major}</th>
                      {SEMESTERS.map((semester) => (
                        <td key={semester} className={cycleAllowed(major, semester) ? undefined : 'is-off-cycle'}>
                          <input type="number" min="0" max="20" step="1" inputMode="numeric"
                            disabled={!cycleAllowed(major, semester)}
                            title={cycleAllowed(major, semester) ? undefined : `Not a ${form.season} semester`}
                            aria-label={`${major} semester ${semester} study groups`}
                            value={form.studyGroups[major][semester]}
                            onChange={(e) => setField('studyGroups', {
                              ...form.studyGroups,
                              [major]: { ...form.studyGroups[major], [semester]: e.target.value },
                            })} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {fieldErrors.studyGroups && <p className="field-error">{fieldErrors.studyGroups}</p>}
          </fieldset>
          <div className="admin-form-actions">
            <Button variant="primary" type="submit" disabled={isSaving}>
              {isSaving
                ? (editingTerm ? 'Saving…' : 'Creating…')
                : (editingTerm ? 'Save changes' : 'Create term')}
            </Button>
            <Button variant="quiet" type="button" onClick={() => setIsCreating(false)}>Cancel</Button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="admin-panel">
      <div className="admin-panel-heading">
        <h2>Academic terms</h2>
        <Button variant="primary" type="button" onClick={() => openForm()}>New term</Button>
      </div>
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      {loadError && (
        <p className="form-error" role="alert">
          {loadError} <Button type="button" onClick={loadTerms}>Try again</Button>
        </p>
      )}
      {isLoading ? (
        <LoadingState label="Loading terms" />
      ) : terms.length ? (
        <div className="admin-table-wrap">
          <table className="admin-table terms-table">
            <thead>
              <tr>
                <th>Term</th>
                {DATE_FIELDS.map(([field, label]) => <th key={field}>{label}</th>)}
                <th scope="col" className="row-actions"><span className="visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {terms.map((term) => (
                <tr key={term._id}>
                  <th scope="row">{term.name}</th>
                  {DATE_FIELDS.map(([field]) => <td key={field}>{formatDay(term[field])}</td>)}
                  <td className="row-actions">
                    <div className="table-actions term-actions">
                      <IconButton kind="edit" label={`Edit ${term.name}`} onClick={() => openForm(term)} />
                      {/* Requirement 24: fill a new term by copying an earlier term's offerings. */}
                      {onNavigate && (
                        <Button compact type="button" onClick={() => onNavigate(`course-offerings/copy-into/${term._id}`)}
                          aria-label={`Copy offerings into ${term.name}`}>
                          <Copy size={14} aria-hidden="true" /> Copy offerings
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        !loadError && <p className="admin-empty">No terms yet. Use “New term” to create the first one.</p>
      )}
    </div>
  );
}
