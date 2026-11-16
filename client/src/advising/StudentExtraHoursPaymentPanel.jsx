import { useEffect, useState } from 'react';

export default function StudentExtraHoursPaymentPanel({ onBack, onSessionExpired }) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [processingId, setProcessingId] = useState(null);
  const [expandedHistory, setExpandedHistory] = useState(null);
  const [historyData, setHistoryData] = useState({});

  async function loadRequests() {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/extra-hours/me', { credentials: 'include' });
      if (response.status === 401) return onSessionExpired();
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Failed to load requests.');
      setRequests(result.requests);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadRequests(); }, []);

  const handleSettle = async (requestId, option) => {
    setProcessingId(requestId);
    setError('');
    setSuccessMessage('');
    try {
      const response = await fetch(`/api/extra-hours/${requestId}/settle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ settlementOption: option })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Payment failed.');
      
      setSuccessMessage(result.message);
      await loadRequests();
    } catch (err) {
      setError(err.message);
    } finally {
      setProcessingId(null);
    }
  };

  const loadHistory = async (id) => {
    if (expandedHistory === id) {
      setExpandedHistory(null);
      return;
    }
    try {
      const response = await fetch(`/api/extra-hours/${id}/history`, { credentials: 'include' });
      const result = await response.json();
      if (response.ok) {
        setHistoryData(prev => ({ ...prev, [id]: result.history }));
        setExpandedHistory(id);
      }
    } catch (err) {
      console.error(err);
    }
  };

  if (loading) return <p>Loading your extra hours requests...</p>;

  return (
    <section className="page-content">
      <div className="page-heading">
        <h1>Extra Credit Hours</h1>
        <button className="text-button" onClick={onBack}>Back to Overview</button>
      </div>

      {error && <p className="form-error">{error}</p>}
      {successMessage && <p className="form-success" style={{ color: 'green' }}>{successMessage}</p>}

      {requests.length === 0 ? (
        <p>You have no extra hours requests at this time.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {requests.map(req => (
            <div key={req._id} style={{ border: '1px solid #ccc', padding: '20px', borderRadius: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <h3>Request for {req.term?.name || 'Term'}</h3>
                <span style={{ fontWeight: 'bold', color: req.status === 'Paid' || req.status === 'Deferred' ? 'green' : req.status === 'Rejected' || req.status === 'Withdrawn' ? 'red' : 'orange' }}>
                  Status: {req.status}
                </span>
              </div>
              
              <p><strong>Total Cost:</strong> {req.totalCostMinor / 100} EGP</p>
              
              <div style={{ marginBottom: '15px' }}>
                <strong>Courses:</strong>
                <ul>
                  {req.courses.map(c => (
                    <li key={c._id}>{c.courseCode} - {c.courseName} ({c.isRepeat ? 'Repeat' : 'New'}) - {c.costMinor / 100} EGP</li>
                  ))}
                </ul>
              </div>

              {req.coordinatorNote && (
                <p><strong>Coordinator Note:</strong> {req.coordinatorNote}</p>
              )}

              {req.status === 'Awaiting Payment Choice' && (
                <div style={{ marginTop: '15px', padding: '15px', background: '#f9f9f9', borderRadius: '5px' }}>
                  <h4>Choose Payment Method</h4>
                  <div style={{ display: 'flex', gap: '10px', marginTop: '10px' }}>
                    <button className="submit-button" onClick={() => handleSettle(req._id, 'Wallet')} disabled={processingId === req._id}>Pay from Wallet</button>
                    <button className="submit-button" style={{ background: '#555' }} onClick={() => handleSettle(req._id, 'Installment')} disabled={processingId === req._id}>Add to Next Installment</button>
                  </div>
                </div>
              )}

              {/* Req 95: Receipt */}
              {(req.status === 'Paid' || req.status === 'Deferred') && (
                <div style={{ marginTop: '10px', padding: '15px', border: '1px dashed green', borderRadius: '5px', background: '#f0fff0' }}>
                  <h4 style={{ margin: '0 0 10px 0', color: 'green' }}>Payment Receipt</h4>
                  <p style={{ margin: '0 0 5px 0' }}><strong>Status:</strong> {req.status === 'Paid' ? 'Paid in Full' : 'Deferred to Next Installment'}</p>
                  <p style={{ margin: '0 0 5px 0' }}><strong>Amount:</strong> {req.totalCostMinor / 100} EGP</p>
                  <p style={{ margin: '0 0 10px 0' }}><strong>Date:</strong> {new Date(req.updatedAt).toLocaleString()}</p>
                  <button className="text-button" onClick={() => window.print()}>Print / Download Receipt</button>
                </div>
              )}

              {/* Req 96: History Timeline */}
              <div style={{ marginTop: '15px' }}>
                <button className="text-button" onClick={() => loadHistory(req._id)}>
                  {expandedHistory === req._id ? 'Hide History' : 'View Decision History'}
                </button>
                
                {expandedHistory === req._id && historyData[req._id] && (
                  <div style={{ marginTop: '10px', paddingLeft: '15px', borderLeft: '2px solid #ccc' }}>
                    {historyData[req._id].map((step, idx) => (
                      <div key={idx} style={{ marginBottom: '10px' }}>
                        <strong>{step.action}</strong>
                        <br />
                        <small>{new Date(step.date).toLocaleString()}</small>
                        {step.note && <p style={{ margin: '5px 0', fontSize: '0.9em', color: '#555' }}>{step.note}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}