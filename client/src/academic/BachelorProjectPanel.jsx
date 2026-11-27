import Dropdown from '../components/Dropdown.jsx';
import Button from '../components/Button.jsx';
import { useEffect, useState } from 'react';
import LoadingState from '../components/LoadingState.jsx';

const seasons = ['Winter', 'Spring'];

export default function BachelorProjectPanel({ studentId, revision, onSessionExpired, onSaved }) {
  const [data, setData] = useState(null);
  const [season, setSeason] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError('');
      setData(null);
      try {
        const response = await fetch(`/api/student-schedule/students/${encodeURIComponent(studentId)}/bachelor-project`, {
          credentials: 'include',
          signal: controller.signal,
        });
        if (response.status === 401) { onSessionExpired(); return; }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Unable to load bachelor-project eligibility.');
        if (!controller.signal.aborted) {
          setData(result);
          setSeason(result.draft.bachelorProject?.season ?? '');
        }
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [studentId, revision, refresh, onSessionExpired]);

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const response = await fetch(`/api/student-schedule/students/${encodeURIComponent(studentId)}/bachelor-project`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: data.draft.revision, season: season || null }),
      });
      if (response.status === 401) { onSessionExpired(); return; }
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to save bachelor-project selection.');
      await onSaved();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  }

  const eligible = data?.eligibility.eligible === true;
  const hasChanges = data && season !== (data.draft.bachelorProject?.season ?? '');

  return (
    <section className="course-detail-card no-print" aria-labelledby="bachelor-project-heading">
      <h2 id="bachelor-project-heading">Bachelor project</h2>
      {loading ? <LoadingState label="Loading bachelor-project eligibility" /> : error && !data ? <div role="alert">
        <p>{error}</p><Button type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</Button>
      </div> : data && <>
        <p>{data.eligibility.eligible == null
          ? `Eligibility cannot be determined: ${data.eligibility.reason}`
          : `${eligible ? 'Eligible' : 'Not eligible'}: ${data.eligibility.reason}`}</p>
        <p>With the project, the draft may include up to {data.courseLimits.maximumCourses} other courses, including at most {data.courseLimits.maximumCoreCourses} core courses and {data.courseLimits.maximumHumanitiesCourses} humanities courses. Each companion course needs approved extra hours and wallet payment or an installment arrangement.</p>
        {data.courseLimits.issues.length > 0 && (
          <div className="schedule-assignment-error draft-issue-list" role="alert">
            <p>Resolve these before adding the project:</p>
            <ul>{data.courseLimits.issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>
          </div>
        )}
        <form onSubmit={save}>
          <label>
            Project season
            <Dropdown value={season} disabled={saving} onChange={(event) => setSeason(event.target.value)}>
              <option value="">No bachelor project selected</option>
              {seasons.map((item) => <option value={item} key={item}>{item}</option>)}
            </Dropdown>
          </label>
          {error && <div className="schedule-assignment-error" role="alert">
            <p>{error}</p>
            <Button variant="quiet" type="button" onClick={() => setRefresh((value) => value + 1)}>Refresh eligibility</Button>
          </div>}
          <Button variant="primary" type="submit"
            disabled={saving || !hasChanges || (Boolean(season) && (!eligible || data.courseLimits.issues.length > 0))}>
            {saving ? 'Saving bachelor project…' : 'Save bachelor-project selection'}
          </Button>
          {hasChanges && (
            <Button variant="quiet" type="button" disabled={saving}
              onClick={() => setSeason(data.draft.bachelorProject?.season ?? '')}>
              Discard change
            </Button>
          )}
        </form>
      </>}
    </section>
  );
}
