import useNavigationState from '../hooks/useNavigationState.js';
import { useEffect, useState } from 'react';
import LoadingState from '../components/LoadingState.jsx';
import GraduationPlanDetail from '../academic/GraduationPlanDetail.jsx';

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

const EMPTY_FILTERS = { advisorId: '', status: '', from: '', to: '' };
const PLAN_STATUSES = ['submitted', 'accepted'];

// Requirements 110-113: a Coordinator views, filters and searches submitted graduation
// plans, and accepts or rejects them. Private drafts never appear here.
export default function GraduationPlansPage({ onSessionExpired }) {
  const [plans, setPlans] = useState([]);
  const [advisors, setAdvisors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [filterInputs, setFilterInputs] = useState(EMPTY_FILTERS);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [selectedPlanId, setSelectedPlanId] = useNavigationState('');
  const [planDetails, setPlanDetails] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState('');
  const [detailsRefresh, setDetailsRefresh] = useState(0);
  const [responseNote, setResponseNote] = useState('');
  const [decisionError, setDecisionError] = useState('');
  const [decisionMessage, setDecisionMessage] = useState('');
  const [decisionSaving, setDecisionSaving] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadPlans() {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams();
        if (search) params.set('search', search);
        for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
        const queryString = params.toString();
        const response = await fetch(`/api/graduation-plans${queryString ? `?${queryString}` : ''}`, { credentials: 'include' });
        const result = await response.json();
        if (response.status === 401) { onSessionExpired(); return; }
        if (!response.ok) throw new Error(result.error || 'Unable to load graduation plans.');
        if (active) {
          setPlans(result.plans);
          setAdvisors(result.advisors);
        }
      } catch (failure) {
        if (active) setError(failure.message || 'Unable to load graduation plans.');
      } finally {
        if (active) setLoading(false);
      }
    }
    loadPlans();
    return () => { active = false; };
  }, [refresh, search, filters, onSessionExpired]);

  useEffect(() => {
    if (!selectedPlanId) return undefined;
    let active = true;
    async function loadDetails() {
      setDetailsLoading(true);
      setDetailsError('');
      setPlanDetails(null);
      setResponseNote('');
      setDecisionError('');
      setDecisionMessage('');
      try {
        const response = await fetch(`/api/graduation-plans/${encodeURIComponent(selectedPlanId)}`, { credentials: 'include' });
        const result = await response.json();
        if (response.status === 401) { onSessionExpired(); return; }
        if (!response.ok) throw new Error(result.error || 'Unable to load plan details.');
        if (active) setPlanDetails(result.plan);
      } catch (failure) {
        if (active) setDetailsError(failure.message || 'Unable to load graduation plan details.');
      } finally {
        if (active) setDetailsLoading(false);
      }
    }
    loadDetails();
    return () => { active = false; };
  }, [selectedPlanId, detailsRefresh, onSessionExpired]);

  async function decidePlan(decision) {
    setDecisionSaving(true);
    setDecisionError('');
    setDecisionMessage('');
    try {
      const response = await fetch(`/api/graduation-plans/${encodeURIComponent(selectedPlanId)}/decision`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, responseNote }),
      });
      const result = await response.json();
      if (response.status === 401) { onSessionExpired(); return; }
      if (!response.ok) throw new Error(result.error || 'Unable to save the decision.');
      setPlanDetails(result.plan);
      setDecisionMessage(result.plan.status === 'accepted'
        ? 'Plan accepted. It is now visible to the student.'
        : 'Plan rejected. It has returned to the Advisor as a private draft for correction.');
      setRefresh((value) => value + 1);
    } catch (failure) {
      setDecisionError(failure.message || 'Unable to save the decision.');
    } finally {
      setDecisionSaving(false);
    }
  }

  const hasActiveFilters = Boolean(search || Object.values(filters).some(Boolean));

  if (selectedPlanId) {
    return (
      <section className="mandatory-removal-requests" aria-labelledby="graduation-plan-detail-title">
        <div className="admin-panel-heading">
          <div>
            <p className="eyebrow">COORDINATOR REVIEW</p>
            <h2 id="graduation-plan-detail-title">Graduation plan details</h2>
          </div>
          <div className="advising-directory-actions">
            <button className="text-button" type="button" onClick={() => setSelectedPlanId('')}>Back to results</button>
            <button className="text-button" type="button" disabled={detailsLoading} onClick={() => setDetailsRefresh((value) => value + 1)}>Refresh details</button>
          </div>
        </div>
        {detailsLoading && <LoadingState label="Loading graduation plan details" />}
        {detailsError && <div className="form-error" role="alert">
          <p>{detailsError}</p>
          <button className="text-button" type="button" onClick={() => setDetailsRefresh((value) => value + 1)}>Try again</button>
        </div>}
        {decisionError && <p className="form-error" role="alert">{decisionError}</p>}
        {decisionMessage && <p role="status">{decisionMessage}</p>}
        {planDetails && <GraduationPlanDetail plan={planDetails} />}
        {planDetails?.status === 'submitted' && <section className="mandatory-removal-decision" aria-label="Decide graduation plan">
          <label htmlFor="graduation-plan-response-note">Coordinator response note
            <textarea
              id="graduation-plan-response-note"
              minLength={5}
              maxLength={500}
              value={responseNote}
              onChange={(event) => setResponseNote(event.target.value)}
              required
            />
          </label>
          <div className="mandatory-removal-decision-actions">
            <button className="text-button" type="button" disabled={decisionSaving || responseNote.trim().length < 5} onClick={() => decidePlan('accept')}>
              {decisionSaving ? 'Saving…' : 'Accept plan'}
            </button>
            <button className="text-button" type="button" disabled={decisionSaving || responseNote.trim().length < 5} onClick={() => decidePlan('reject')}>
              {decisionSaving ? 'Saving…' : 'Reject plan'}
            </button>
          </div>
          {!decisionSaving && responseNote.trim().length < 5 && (
            <p className="mandatory-removal-decision-hint">Write a response note of at least 5 characters to enable a decision ({responseNote.trim().length}/5).</p>
          )}
        </section>}
      </section>
    );
  }

  return (
    <section className="mandatory-removal-requests" aria-labelledby="graduation-plans-title">
      <div className="admin-panel-heading">
        <div>
          <p className="eyebrow">COORDINATOR REVIEW</p>
          <h2 id="graduation-plans-title">Graduation plans</h2>
        </div>
        <button className="text-button" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh</button>
      </div>
      <p className="workflow-dashboard-intro">
        Search by student ID, Advisor name or Advisor GUC email. Filter by Advisor, status or inclusive submission-date
        range. Accepting confirms the student can complete the remaining requirements within one year; rejecting
        returns the plan to the Advisor as a private draft to correct and resubmit.
      </p>
      <form className="mandatory-removal-search" onSubmit={(event) => {
        event.preventDefault();
        setSearch(searchInput.trim());
        setFilters(filterInputs);
      }}>
        <label htmlFor="graduation-plan-search">Search plans
          <input
            id="graduation-plan-search"
            type="search"
            maxLength={254}
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
          />
        </label>
        <label htmlFor="graduation-plan-advisor">Advisor
          <select id="graduation-plan-advisor" value={filterInputs.advisorId} onChange={(event) => setFilterInputs((current) => ({ ...current, advisorId: event.target.value }))}>
            <option value="">All Advisors</option>
            {advisors.map((advisor) => <option key={advisor.id} value={advisor.id}>{advisor.fullName}</option>)}
          </select>
        </label>
        <label htmlFor="graduation-plan-status">Status
          <select id="graduation-plan-status" value={filterInputs.status} onChange={(event) => setFilterInputs((current) => ({ ...current, status: event.target.value }))}>
            <option value="">All statuses</option>
            {PLAN_STATUSES.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}
          </select>
        </label>
        <label htmlFor="graduation-plan-from">Submitted from
          <input id="graduation-plan-from" type="date" value={filterInputs.from} onChange={(event) => setFilterInputs((current) => ({ ...current, from: event.target.value }))} />
        </label>
        <label htmlFor="graduation-plan-to">Submitted through
          <input id="graduation-plan-to" type="date" value={filterInputs.to} onChange={(event) => setFilterInputs((current) => ({ ...current, to: event.target.value }))} />
        </label>
        <button className="text-button" type="submit" disabled={loading}>Apply</button>
        {hasActiveFilters && <button className="text-button" type="button" disabled={loading} onClick={() => {
          setSearchInput('');
          setSearch('');
          setFilterInputs(EMPTY_FILTERS);
          setFilters(EMPTY_FILTERS);
        }}>Clear filters</button>}
      </form>
      {loading && <LoadingState label="Loading graduation plans" />}
      {error && <div className="form-error" role="alert">
        <p>{error}</p>
        <button className="text-button" type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</button>
      </div>}
      {!loading && !error && !plans.length && <p className="admin-empty">{search ? 'No plans match this search.' : 'No graduation plans have been submitted.'}</p>}
      {!loading && !error && plans.length > 0 && <>
        <p className="mandatory-totals" role="status">{plans.length} {plans.length === 1 ? 'plan' : 'plans'} found{search ? ` for “${search}”` : ''}</p>
        <div className="admin-table-wrap">
          <table className="admin-table workflow-dashboard-table">
            <caption className="visually-hidden">Submitted graduation plans, newest first</caption>
            <thead><tr>
              <th scope="col">Student</th>
              <th scope="col">Advisor</th>
              <th scope="col">Submitted</th>
              <th scope="col">Status</th>
              <th scope="col">Details</th>
            </tr></thead>
            <tbody>{plans.map((plan) => <tr key={plan.id}>
              <th scope="row">{plan.student.fullName}<span className="student-directory-subtext">{plan.student.studentId || 'Student ID not provided'}</span></th>
              <td>{plan.advisor.fullName}</td>
              <td>{formatDate(plan.submittedAt)}</td>
              <td><span className={statusClass(plan.status)}>{statusLabel(plan.status)}</span></td>
              <td><button className="text-button" type="button" aria-label={`Open the graduation plan for ${plan.student.fullName}`} onClick={() => setSelectedPlanId(plan.id)}>Open details</button></td>
            </tr>)}</tbody>
          </table>
        </div>
      </>}
    </section>
  );
}
