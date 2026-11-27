import Button from '../components/Button.jsx';
import { useEffect, useState } from 'react';
import useNavigationState from '../hooks/useNavigationState.js';
import '../advising/advising.css';
import './academic.css';
import LoadingState from '../components/LoadingState.jsx';
import GraduationPlanDetail from './GraduationPlanDetail.jsx';

function statusLabel(status) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function statusClass(status) {
  if (status === 'submitted') return 'staff-status staff-status-attention';
  if (status === 'accepted') return 'staff-status staff-status-positive';
  return 'staff-status';
}

function formatDate(value) {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not recorded' : date.toLocaleString();
}

// Requirement 110: an Advisor views the graduation plans they submitted and their statuses.
// Private drafts are not shown here; they live on each student's own "Graduation plan" page.
export default function MyGraduationPlansPage({ onSessionExpired, onBack, backLabel = 'Back' }) {
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [selectedId, setSelectedId] = useNavigationState('');
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const response = await fetch('/api/graduation-plans/mine', { credentials: 'include' });
        const result = await response.json();
        if (response.status === 401) { onSessionExpired(); return; }
        if (!response.ok) throw new Error(result.error || 'Unable to load your graduation plans.');
        if (active) setPlans(result.plans);
      } catch (failure) {
        if (active) setError(failure.message);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, [refresh, onSessionExpired]);

  useEffect(() => {
    if (!selectedId) return undefined;
    let active = true;
    async function loadDetail() {
      setDetailLoading(true);
      setDetailError('');
      setDetail(null);
      try {
        const response = await fetch(`/api/graduation-plans/${encodeURIComponent(selectedId)}`, { credentials: 'include' });
        const result = await response.json();
        if (response.status === 401) { onSessionExpired(); return; }
        if (!response.ok) throw new Error(result.error || 'Unable to load plan details.');
        if (active) setDetail(result.plan);
      } catch (failure) {
        if (active) setDetailError(failure.message);
      } finally {
        if (active) setDetailLoading(false);
      }
    }
    loadDetail();
    return () => { active = false; };
  }, [selectedId, onSessionExpired]);

  if (selectedId) {
    return (
      <section className="mandatory-removal-requests" aria-labelledby="my-graduation-plan-detail-title">
        <div className="admin-panel-heading">
          <div>
            <h2 id="my-graduation-plan-detail-title">Submitted plan details</h2>
          </div>
          <Button variant="quiet" type="button" onClick={() => setSelectedId('')}>Back to results</Button>
        </div>
        {detailLoading && <LoadingState label="Loading plan details" />}
        {detailError && <div className="form-error" role="alert">
          <p>{detailError}</p>
          <Button type="button" onClick={() => setSelectedId(selectedId)}>Try again</Button>
        </div>}
        {detail && <GraduationPlanDetail plan={detail} />}
      </section>
    );
  }

  return (
    <section className="advising-students-page academic-history-page" aria-labelledby="my-graduation-plans-title">
      <div className="advising-directory-heading">
        <div>
          <h1 id="my-graduation-plans-title">Submitted graduation plans</h1>
        </div>
        <div className="advising-directory-actions">
          <Button variant="quiet" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh</Button>
          {onBack && <Button variant="quiet" type="button" onClick={onBack}>{backLabel}</Button>}
        </div>
      </div>
      <p className="mandatory-rule">
        Private drafts are not listed here. Open a student's own "Graduation plan" page from the student directory to
        build, edit or submit a draft.
      </p>
      {loading ? <LoadingState label="Loading your graduation plans" /> : error ? <div role="alert" className="advising-directory-error">
        <p>{error}</p><Button type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</Button>
      </div> : plans.length ? (
        <div className="admin-table-wrap">
          <table className="admin-table workflow-dashboard-table">
            <caption className="visually-hidden">Submitted graduation plans, newest first</caption>
            <thead><tr>
              <th scope="col">Student</th>
              <th scope="col">Submitted</th>
              <th scope="col">Status</th>
              <th scope="col">Details</th>
            </tr></thead>
            <tbody>{plans.map((plan) => (
              <tr key={plan.id}>
                <th scope="row">{plan.student.fullName}<span className="student-directory-subtext">{plan.student.studentId || 'Student ID not provided'}</span></th>
                <td>{formatDate(plan.submittedAt)}</td>
                <td>{plan.returnedForChanges
                  ? <span className="staff-status staff-status-negative" title={plan.lastDecision?.responseNote}>Rejected · returned for changes</span>
                  : <span className={statusClass(plan.status)}>{statusLabel(plan.status)}</span>}</td>
                <td><Button variant="quiet" type="button" onClick={() => setSelectedId(plan.id)}>Open details</Button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : <p className="admin-empty">You have not submitted any graduation plans yet.</p>}
    </section>
  );
}
