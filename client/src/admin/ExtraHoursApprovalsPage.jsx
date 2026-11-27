import Button from '../components/Button.jsx';
import { responseErrorMessage } from '../utils/apiErrors.js';
import { DirectoryChoiceFilter } from '../components/StudentDirectoryFilters.jsx';
import LoadingState from '../components/LoadingState.jsx';
import { useEffect, useRef, useState } from 'react';
import { Filter, X } from 'lucide-react';

// Requirement 86's filters (the server derives each from the request status).
const DECISIONS = ['Pending', 'Approved', 'Rejected', 'Withdrawn'];
const SETTLEMENT_OPTIONS = [['Wallet', 'Wallet'], ['Gateway', 'Payment gateway'], ['Installment', 'Next installment'], ['None', 'Not settled']];
const SETTLEMENT_STATUSES = ['Awaiting Payment Choice', 'Paid', 'Deferred', 'Cancelled', 'Refunded'];
const EMPTY_FILTERS = { advisorId: [], decision: [], settlementOption: [], settlementStatus: [] };

export default function ExtraHoursApprovalsPage({ onBack, onSessionExpired, embedded = false }) {
  const [requests, setRequests] = useState([]);
  const [advisors, setAdvisors] = useState([]);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const searchBox = useRef(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // New state for our custom decision modal
  const [decisionTarget, setDecisionTarget] = useState(null); // { id, decision, studentName }
  const [decisionNote, setDecisionNote] = useState('');

  // Search as you type, after a short pause; Enter searches at once (as on the other lists).
  useEffect(() => {
    const query = searchInput.trim();
    if (!query || query === search) return undefined;
    const timer = setTimeout(() => setSearch(query), 300);
    return () => clearTimeout(timer);
  }, [searchInput, search]);

  function changeSearch(value) {
    setSearchInput(value);
    if (!value.trim()) setSearch('');
  }

  useEffect(() => {
    const controller = new AbortController();
    async function loadRequests() {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams();
        if (search) params.set('search', search);
        for (const [key, values] of Object.entries(filters)) for (const value of values) params.append(key, value);
        const queryString = params.toString();
        const res = await fetch(`/api/extra-hours${queryString ? `?${queryString}` : ''}`, { credentials: 'include', signal: controller.signal });
        if (res.status === 401) return onSessionExpired();
        const data = await res.json();
        if (!res.ok) throw new Error(responseErrorMessage(res, data));
        if (!controller.signal.aborted) {
          setRequests(data.requests);
          setAdvisors(data.advisors ?? []);
        }
      } catch (err) {
        if (!controller.signal.aborted) setError(err.message || 'Unable to load extra-hours requests.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    loadRequests();
    return () => controller.abort();
  }, [refresh, search, filters, onSessionExpired]);

  const fetchRequests = () => setRefresh((value) => value + 1);
  const activeFilterCount = Object.values(filters).filter((value) => value.length > 0).length;
  const hasActiveFilters = Boolean(search || activeFilterCount);
  const setFilter = (key) => (values) => setFilters((current) => ({ ...current, [key]: values }));

  const handleDecision = async () => {
    if (!decisionTarget || decisionNote.trim().length < 5) return;

    try {
      const res = await fetch(`/api/extra-hours/${decisionTarget.id}/decision`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ decision: decisionTarget.decision, note: decisionNote })
      });
      if (!res.ok) throw new Error('Failed to update decision.');

      setDecisionTarget(null); // Close modal
      setDecisionNote('');     // Clear note
      fetchRequests();         // Refresh list
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <section className="page-content">
      {/* Inside the coordinator's Requests tabs the page title and back link come from the workspace. */}
      {!embedded && (
        <div className="page-heading">
          <h1>Extra-hours approvals</h1>
          <Button variant="quiet" onClick={onBack}>Back to overview</Button>
        </div>
      )}

      {error && <div className="form-error" role="alert">
        <p>{error}</p>
        <Button type="button" onClick={fetchRequests}>Try again</Button>
      </div>}

      <p className="workflow-dashboard-intro">Search by student ID or name. Filter by requesting Advisor, Coordinator decision, settlement option or settlement status.</p>
      <form className="student-directory-filters mandatory-removal-toolbar" role="search" onSubmit={(event) => {
        event.preventDefault();
        setSearch(searchInput.trim());
      }}>
        <div className="mandatory-removal-query">
          <input ref={searchBox} aria-label="Search extra-hours requests" type="search" maxLength={254}
            placeholder="Search by student ID or name"
            value={searchInput} onChange={(event) => changeSearch(event.target.value)} />
          {searchInput && <button type="button" className="mandatory-removal-query-clear" aria-label="Clear search"
            onClick={() => { changeSearch(''); searchBox.current?.focus(); }}><X size={16} aria-hidden="true" /></button>}
        </div>
        <Button type="button" aria-expanded={filtersOpen} aria-controls="extra-hours-filters"
          onClick={() => setFiltersOpen((open) => !open)}>
          <Filter size={17} aria-hidden="true" /> Filters{activeFilterCount > 0 && ` (${activeFilterCount})`}
        </Button>
      </form>
      <form id="extra-hours-filters" className="student-directory-filter-menu" aria-label="Filter extra-hours requests" hidden={!filtersOpen}
        onSubmit={(event) => event.preventDefault()}>
        <DirectoryChoiceFilter id="extra-hours-advisor" label="Requesting Advisor" allLabel="All Advisors"
          items={advisors.map((advisor) => ({ value: advisor.id, label: advisor.fullName }))} selected={filters.advisorId}
          onChange={setFilter('advisorId')} />
        <DirectoryChoiceFilter id="extra-hours-decision" label="Coordinator decision" allLabel="All decisions"
          items={DECISIONS.map((value) => ({ value, label: value }))} selected={filters.decision}
          onChange={setFilter('decision')} />
        <DirectoryChoiceFilter id="extra-hours-option" label="Settlement option" allLabel="All options"
          items={SETTLEMENT_OPTIONS.map(([value, label]) => ({ value, label }))} selected={filters.settlementOption}
          onChange={setFilter('settlementOption')} />
        <DirectoryChoiceFilter id="extra-hours-settlement" label="Settlement status" allLabel="All settlement statuses"
          items={SETTLEMENT_STATUSES.map((value) => ({ value, label: value }))} selected={filters.settlementStatus}
          onChange={setFilter('settlementStatus')} />
        {hasActiveFilters && <Button variant="quiet" type="button" disabled={loading} onClick={() => {
          setSearchInput('');
          setSearch('');
          setFilters(EMPTY_FILTERS);
        }}>Clear filters</Button>}
      </form>

      {loading ? (
        <LoadingState label="Loading requests" />
      ) : requests.length === 0 ? (
        <p className="admin-empty">{hasActiveFilters ? 'No requests match your search and filters.' : 'No extra-hours requests have been submitted.'}</p>
      ) : (
        <>
        <p className="mandatory-totals" role="status">{requests.length} {requests.length === 1 ? 'request' : 'requests'} found{search ? ` for “${search}”` : ''}</p>
        <div className="record-list">
          {requests.map(req => (
            <div key={req._id} className="record-card">
              <div className="record-heading">
                <div>
                  <strong>Student:</strong> {req.student?.fullName} ({req.student?.studentProfile?.studentId})<br/>
                  <strong>Advisor:</strong> {req.advisor?.fullName}<br/>
                  <strong>Total Cost:</strong> {(req.totalCostMinor / 100).toFixed(2)} EGP
                </div>
                <div>
                  <span className={`status-badge ${req.status.toLowerCase().replace(/\s/g, '-')}`} >
                    {req.status}
                  </span>
                </div>
              </div>

              <div>
                <strong>Courses:</strong>
                <ul>
                  {req.courses.map(c => (
                    <li key={c._id}>{c.courseCode} - {c.courseName} ({c.creditHours} credits) - {c.isRepeat ? 'Repeat' : 'New'}</li>
                  ))}
                </ul>
              </div>

              {req.status === 'Pending' && (
                <div className="record-actions">
                  <Button variant="primary" onClick={() => { setDecisionTarget({ id: req._id, decision: 'Approved', studentName: req.student?.fullName }); setDecisionNote(''); }}>Approve</Button>
                  <Button variant="danger-outline" onClick={() => { setDecisionTarget({ id: req._id, decision: 'Rejected', studentName: req.student?.fullName }); setDecisionNote(''); }}>Reject</Button>
                </div>
              )}
            </div>
          ))}
        </div>
        </>
      )}

      {/* Custom Decision Modal */}
      {decisionTarget && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ backgroundColor: 'white', padding: '2rem', borderRadius: '8px', maxWidth: '500px', width: '100%', boxShadow: '0 4px 6px rgba(0,0,0,0.1)' }}>
            <h2 style={{ marginBottom: '1rem', fontSize: '1.5rem', color: '#333' }}>
              {decisionTarget.decision === 'Approved' ? 'Approve Request' : 'Reject Request'}
            </h2>
            <p style={{ marginBottom: '1rem', fontSize: '0.9rem', color: '#666' }}>
              You must provide a response note of at least 5 characters for {decisionTarget.studentName}. This will be visible to the Advisor and Student.
            </p>
            
            <textarea
              value={decisionNote}
              onChange={(e) => setDecisionNote(e.target.value)}
              placeholder="Enter your response note here..."
              rows={4}
              style={{ width: '100%', padding: '0.75rem', marginBottom: '1.5rem', borderRadius: '4px', border: '1px solid #ccc', fontFamily: 'inherit', resize: 'vertical' }}
            />
            
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem' }}>
              <Button variant="quiet" onClick={() => setDecisionTarget(null)}>Cancel</Button>
              <Button 
                variant={decisionTarget.decision === 'Approved' ? 'primary' : 'danger'} 
                onClick={handleDecision}
                disabled={decisionNote.trim().length < 5}
              >
                Confirm {decisionTarget.decision}
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}