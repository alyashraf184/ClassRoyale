import useNavigationState from '../hooks/useNavigationState.js';
import Button from '../components/Button.jsx';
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

const emptyForm = {
  season: 'Winter',
  year: String(new Date().getFullYear()),
  termStart: '',
  termEnd: '',
  teachingStart: '',
  teachingEnd: '',
  advisingDeadline: '',
  swapDeadline: '',
};

function formatDay(value) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value));
}

export default function TermsPage({ onSessionExpired }) {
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
      if (!response.ok) throw new Error(result.error);
      setTerms(result.terms);
    } catch {
      setLoadError('Terms could not be loaded. Please try again.');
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

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError('');
    setFieldErrors({});
    setIsSaving(true);
    try {
      const response = await fetch(editingTerm ? `/api/terms/${editingTerm._id}` : '/api/terms', {
        method: editingTerm ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(form),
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
    } catch {
      setFormError('The server is unavailable. Please try again shortly.');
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
        <form className="admin-form" onSubmit={handleSubmit} noValidate>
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
          <table className="admin-table">
            <thead>
              <tr>
                <th>Term</th>
                {DATE_FIELDS.map(([field, label]) => <th key={field}>{label}</th>)}
                <th><span className="visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {terms.map((term) => (
                <tr key={term._id}>
                  <th scope="row">{term.name}</th>
                  {DATE_FIELDS.map(([field]) => <td key={field}>{formatDay(term[field])}</td>)}
                  <td>
                    <Button compact type="button" onClick={() => openForm(term)}
                      aria-label={`Edit ${term.name}`}>
                      Edit
                    </Button>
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
