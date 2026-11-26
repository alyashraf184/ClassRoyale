import Button from '../components/Button.jsx';
import { responseErrorMessage } from '../utils/apiErrors.js';
import Dropdown from '../components/Dropdown.jsx';
import LoadingState from '../components/LoadingState.jsx';
import { useEffect, useState } from 'react';

export default function ExtraHoursApprovalsPage({ onBack, onSessionExpired, embedded = false }) {
  const [requests, setRequests] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('Pending');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // New state for our custom decision modal
  const [decisionTarget, setDecisionTarget] = useState(null); // { id, decision, studentName }
  const [decisionNote, setDecisionNote] = useState('');

  const fetchRequests = async () => {
    setLoading(true);
    try {
      const query = new URLSearchParams();
      if (search) query.append('search', search);
      if (statusFilter) query.append('status', statusFilter);

      const res = await fetch(`/api/extra-hours?${query.toString()}`, { credentials: 'include' });
      if (res.status === 401) return onSessionExpired();

      const data = await res.json();
      if (!res.ok) throw new Error(responseErrorMessage(res, data));

      setRequests(data.requests);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRequests();
  }, [statusFilter]);

  const handleSearch = (e) => {
    e.preventDefault();
    fetchRequests();
  };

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

      {error && <p className="form-error" role="alert">{error}</p>}

      <div className="record-filters">
        <form onSubmit={handleSearch}>
          <input
            type="search"
            aria-label="Search students by ID or name"
            placeholder="Student ID or name"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Button type="submit">Search</Button>
        </form>

        <Dropdown aria-label="Request status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="All">All Statuses</option>
          <option value="Pending">Pending</option>
          <option value="Awaiting Payment Choice">Awaiting Payment</option>
          <option value="Rejected">Rejected</option>
        </Dropdown>
      </div>

      {loading ? (
        <LoadingState label="Loading requests" />
      ) : requests.length === 0 ? (
        <p>No requests found.</p>
      ) : (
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