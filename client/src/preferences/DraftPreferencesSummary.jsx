import { useEffect, useState } from 'react';
import Button from '../components/Button.jsx';
import LoadingState from '../components/LoadingState.jsx';
import RankedPreferences from './RankedPreferences.jsx';
import cairoTime from './cairoTime.js';
import './preferences.css';

// Requirement 58: the student's latest preferences for the draft's term, shown beside the
// draft editor so staff can follow them while updating the schedule. Read-only and collapsible.
export default function DraftPreferencesSummary({ studentId, termId, onSessionExpired }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError('');
      try {
        const response = await fetch(
          `/api/scheduling-preferences/students/${encodeURIComponent(studentId)}/terms/${encodeURIComponent(termId)}`,
          { credentials: 'include', signal: controller.signal },
        );
        if (response.status === 401) { onSessionExpired(); return; }
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Unable to load scheduling preferences.');
        if (!controller.signal.aborted) setDetail(data);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [studentId, termId, refresh]);

  const preferences = detail?.preferences;
  const count = preferences?.items?.length ?? 0;
  const summaryHint = loading ? 'Loading…' : error ? 'Could not load'
    : !preferences ? 'None submitted' : `${count} ranked${preferences.note ? ' · note' : ''}`;

  return (
    <details className="draft-preferences" open>
      <summary>
        <span className="draft-preferences-title">Student scheduling preferences</span>
        <span className="draft-preferences-hint">{summaryHint}</span>
      </summary>
      <div className="draft-preferences-body">
        {loading ? <LoadingState label="Loading student preferences" /> : error ? (
          <div role="alert" className="advising-directory-error">
            <p>{error}</p>
            <Button type="button" variant="quiet" onClick={() => setRefresh((value) => value + 1)}>Retry loading preferences</Button>
          </div>
        ) : !preferences ? (
          <p>No scheduling preferences were submitted for {detail?.term?.name || 'this term'}. The draft can still be completed.</p>
        ) : <>
          <p className="preferences-updated">
            Last updated {cairoTime(preferences.updatedAt, { dateStyle: 'long', timeStyle: 'short' })} (Cairo time)
          </p>
          <p className="preferences-notice">Satisfy these only when feasible. Academic and scheduling rules always take priority.</p>
          {count ? <RankedPreferences items={preferences.items} /> : <p>No ranked preferences submitted.</p>}
          {preferences.note && <>
            <h4 className="draft-preferences-note-heading">Student’s note</h4>
            <p className="preferences-note-text">{preferences.note}</p>
          </>}
        </>}
      </div>
    </details>
  );
}
