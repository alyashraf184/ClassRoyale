import Button from '../components/Button.jsx';
import LoadingState from '../components/LoadingState.jsx';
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
    setLoading(true); setError('');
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
    setProcessingId(requestId); setError(''); setSuccessMessage('');
    try {
      const response = await fetch(`/api/extra-hours/${requestId}/settle`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ settlementOption: option })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Payment failed.');
      setSuccessMessage(result.message); await loadRequests();
    } catch (err) {
      setError(err.message);
    } finally {
      setProcessingId(null);
    }
  };

  const loadHistory = async (id) => {
    if (expandedHistory === id) return setExpandedHistory(null);
    try {
      const response = await fetch(`/api/extra-hours/${id}/history`, { credentials: 'include' });
      const result = await response.json();
      if (response.ok) {
        setHistoryData(prev => ({ ...prev, [id]: result.history }));
        setExpandedHistory(id);
      }
    } catch (err) { setError('Unable to load decision history.'); }
  };

  if (loading) return <LoadingState label="Loading extra-hours requests" />;

  return (
    <section className="page-content">
      <div className="page-heading">
        <h1>Extra credit hours</h1>
        <Button variant="quiet" onClick={onBack}>Back to Overview</Button>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      {successMessage && <p className="form-success" role="status">{successMessage}</p>}

      {requests.length === 0 ? (
        <p>You have no extra hours requests at this time.</p>
      ) : (
        <div className="record-list">
          {requests.map(req => (
            <div key={req._id} className="record-card">
              <div className="record-heading">
                <h3>Request for {req.term?.name || 'Term'}</h3>
                <span className={`status-badge ${req.status.toLowerCase().replaceAll(' ', '-')}`}>Status: {req.status}</span>
              </div>
              
              <p><strong>Total Cost:</strong> {req.totalCostMinor / 100} EGP</p>
              
              <div>
                <strong>Courses:</strong>
                <ul>
                  {req.courses.map(c => (
                    <li key={c._id}>{c.courseCode} - {c.courseName} ({c.isRepeat ? 'Repeat' : 'New'}) - {c.costMinor / 100} EGP</li>
                  ))}
                </ul>
              </div>

              {req.coordinatorNote && <p><strong>Coordinator Note:</strong> {req.coordinatorNote}</p>}

              {req.status === 'Awaiting Payment Choice' && (
                <div className="payment-choice">
                  <h4>Choose Payment Method</h4>
                  <div className="record-actions" style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <Button variant="primary" onClick={() => handleSettle(req._id, 'Wallet')} disabled={processingId === req._id}>Pay from Wallet</Button>
                    <Button variant="secondary" onClick={() => handleSettle(req._id, 'Gateway')} disabled={processingId === req._id}>Pay via Card Gateway</Button>
                    <Button onClick={() => handleSettle(req._id, 'Installment')} disabled={processingId === req._id}>Add to Next Installment</Button>
                  </div>
                </div>
              )}

              {/* Req 94: Receipt Generation */}
              {(req.status === 'Paid' || req.status === 'Deferred') && (
                <div className="payment-receipt">
                  <h4>{req.status === 'Deferred' ? 'Deferred-Payment Confirmation' : 'Payment Receipt'}</h4>
                  <p><strong>Status:</strong> {req.status === 'Paid' ? 'Paid in Full' : 'Deferred to Next Installment'}</p>
                  <p><strong>Payment Method:</strong> {req.settlementOption}</p>
                  <p><strong>Amount:</strong> {req.totalCostMinor / 100} EGP</p>
                  <p><strong>Reference:</strong> {req.paymentReference || 'N/A'}</p>
                  <p><strong>Date:</strong> {new Date(req.updatedAt).toLocaleString()}</p>
                  <Button onClick={() => window.print()}>Print / Download Receipt</Button>
                </div>
              )}

              {/* Req 95: Decision History */}
              <div>
                <Button variant="quiet" onClick={() => loadHistory(req._id)}>
                  {expandedHistory === req._id ? 'Hide History' : 'View Decision History'}
                </Button>
                {expandedHistory === req._id && historyData[req._id] && (
                  <div className="decision-history">
                    {historyData[req._id].map((step, idx) => (
                      <div key={idx}>
                        <strong>{step.action}</strong><br />
                        <small>{new Date(step.date).toLocaleString()}</small>
                        {step.note && <p>{step.note}</p>}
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