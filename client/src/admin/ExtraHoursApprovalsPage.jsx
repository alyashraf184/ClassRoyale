import { useEffect, useState } from 'react';

export default function ExtraHoursApprovalsPage({ onBack, onSessionExpired }) {
  const [requests, setRequests] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('Pending');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchRequests = async () => {
    setLoading(true);
    try {
      const query = new URLSearchParams();
      if (search) query.append('search', search);
      if (statusFilter) query.append('status', statusFilter);

      const res = await fetch(`/api/extra-hours?${query.toString()}`, { credentials: 'include' });
      if (res.status === 401) return onSessionExpired();
      
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      
      setRequests(data.requests);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRequests();
  }, [statusFilter]); // Re-fetch when filter changes

  const handleSearch = (e) => {
    e.preventDefault();
    fetchRequests();
  };

  const handleDecision = async (id, decision) => {
    const note = decision === 'Rejected' ? window.prompt('Enter a reason for rejection:') : '';
    if (decision === 'Rejected' && note === null) return; // User cancelled prompt

    try {
      const res = await fetch(`/api/extra-hours/${id}/decision`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ decision, note })
      });
      if (!res.ok) throw new Error('Failed to update decision.');
      
      // Refresh the list
      fetchRequests();
    } catch (err) {
      alert(err.message);
    }
  };

  return (
    <section className="page-content">
      <div className="page-heading">
        <h1>Extra Hours Approvals</h1>
        <button className="text-button" onClick={onBack}>Back to Admin</button>
      </div>

      {error && <p className="form-error">{error}</p>}

      <div style={{ display: 'flex', gap: '10px', marginBottom: '20px' }}>
        <form onSubmit={handleSearch} style={{ display: 'flex', gap: '10px', flex: 1 }}>
          <input 
            type="text" 
            placeholder="Search by Student ID or Name..." 
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ padding: '8px', flex: 1 }}
          />
          <button type="submit" className="submit-button">Search</button>
        </form>

        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ padding: '8px' }}>
          <option value="All">All Statuses</option>
          <option value="Pending">Pending</option>
          <option value="Awaiting Payment Choice">Awaiting Payment</option>
          <option value="Rejected">Rejected</option>
        </select>
      </div>

      {loading ? (
        <p>Loading requests...</p>
      ) : requests.length === 0 ? (
        <p>No requests found.</p>
      ) : (
        <div className="requests-list" style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
          {requests.map(req => (
            <div key={req._id} style={{ border: '1px solid #ccc', padding: '15px', borderRadius: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px' }}>
                <div>
                  <strong>Student:</strong> {req.student?.fullName} ({req.student?.studentProfile?.studentId})<br/>
                  <strong>Advisor:</strong> {req.advisor?.fullName}<br/>
                  <strong>Total Cost:</strong> {(req.totalCostMinor / 100).toFixed(2)} EGP
                </div>
                <div>
                  <span className={`status-badge ${req.status.toLowerCase().replace(/\s/g, '-')}`} style={{ padding: '5px 10px', background: '#eee', borderRadius: '4px' }}>
                    {req.status}
                  </span>
                </div>
              </div>

              <div style={{ marginBottom: '10px' }}>
                <strong>Courses:</strong>
                <ul>
                  {req.courses.map(c => (
                    <li key={c._id}>{c.courseCode} - {c.courseName} ({c.creditHours} credits) - {c.isRepeat ? 'Repeat' : 'New'}</li>
                  ))}
                </ul>
              </div>

              {req.status === 'Pending' && (
                <div style={{ display: 'flex', gap: '10px', marginTop: '10px' }}>
                  <button className="submit-button" style={{ background: 'green' }} onClick={() => handleDecision(req._id, 'Approved')}>Approve</button>
                  <button className="submit-button" style={{ background: 'red' }} onClick={() => handleDecision(req._id, 'Rejected')}>Reject</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}