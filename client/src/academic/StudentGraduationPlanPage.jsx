import { useEffect, useState } from 'react';
import '../advising/advising.css';
import './academic.css';
import LoadingState from '../components/LoadingState.jsx';
import GraduationPlanDetail from './GraduationPlanDetail.jsx';

// Requirement 114: an Advising Student views their own accepted graduation plan. It becomes
// visible only after Coordinator acceptance; until then (draft, submitted, or rejected back
// to draft) this page shows nothing to view yet.
export default function StudentGraduationPlanPage({ onBack, onSessionExpired }) {
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError('');
      try {
        const response = await fetch('/api/graduation-plans/me', { credentials: 'include', signal: controller.signal });
        if (response.status === 401) { onSessionExpired(); return; }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Unable to load your graduation plan.');
        if (!controller.signal.aborted) setPlan(result.plan);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [refresh, onSessionExpired]);

  return (
    <section className="advising-students-page academic-history-page" aria-labelledby="student-graduation-plan-title">
      <div className="advising-directory-heading">
        <div>
          <p className="eyebrow">GRADUATION PLAN</p>
          <h1 id="student-graduation-plan-title">My graduation plan</h1>
        </div>
        <div className="advising-directory-actions">
          <button className="text-button" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh</button>
          {onBack && <button className="text-button" type="button" onClick={onBack}>Back</button>}
        </div>
      </div>
      {loading ? <LoadingState label="Loading your graduation plan" /> : error ? <div role="alert" className="advising-directory-error">
        <p>{error}</p><button className="text-button" type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</button>
      </div> : plan ? (
        <GraduationPlanDetail plan={plan} />
      ) : (
        <p className="admin-empty">
          You do not have an accepted graduation plan yet. Once your Advisor submits one and the Coordinator accepts
          it, it will appear here.
        </p>
      )}
    </section>
  );
}
