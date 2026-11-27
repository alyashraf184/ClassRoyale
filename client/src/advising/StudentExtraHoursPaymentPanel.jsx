import Button from '../components/Button.jsx';
import { withReason, responseErrorMessage } from '../utils/apiErrors.js';
import { Change, useConfirm } from '../components/ConfirmDialog.jsx';
import { CalendarClock, CreditCard, Wallet } from 'lucide-react';
import LoadingState from '../components/LoadingState.jsx';
import { useEffect, useState } from 'react';

const egp = (minor) => `EGP ${(minor / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function StudentExtraHoursPaymentPanel({ onBack, onSessionExpired }) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [processingId, setProcessingId] = useState(null);
  const [expandedHistory, setExpandedHistory] = useState(null);
  const [historyData, setHistoryData] = useState({});
  const [confirmDialog, askConfirm] = useConfirm();

  // Payments are final, so each option shows the amount (and, for the wallet, the balance after).
  async function requestSettle(req, option) {
    const amount = req.totalCostMinor / 100;
    const money = (value) => `EGP ${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const base = [['Request', req.term?.name || 'Extra hours'], ['Courses', req.courses.map((course) => course.courseCode).join(', ')], ['Amount', money(amount)]];
    let balance = null;
    if (option === 'Wallet') {
      try {
        const response = await fetch('/api/wallet/me', { credentials: 'include' });
        if (response.ok) balance = (await response.json()).wallet?.balanceMinor / 100;
      } catch { /* the balance is a convenience; the server checks it */ }
    }
    const options = {
      Wallet: {
        icon: Wallet, title: `Pay ${money(amount)} from your wallet?`,
        details: [...base, ['Wallet balance', balance == null ? 'Checked when you pay' : <Change from={money(balance)} to={money(balance - amount)} />]],
        effects: [['note', `${money(amount)} is taken from your wallet now.`], ...(balance != null && balance < amount ? [['lost', 'Your balance is too low, so this payment will be refused.']] : [])],
        confirmLabel: 'Pay from wallet',
      },
      Gateway: {
        icon: CreditCard, title: `Pay ${money(amount)} by card?`,
        details: [...base, ['Method', 'Card, on the payment gateway (Stripe test mode)']],
        effects: [
          ['note', 'You go to the payment gateway’s secure page to enter your card. The university never sees or stores your card details.'],
          ['note', 'Your request is marked Paid only after the gateway confirms the payment.'],
        ],
        confirmLabel: 'Continue to payment',
      },
      Installment: {
        icon: CalendarClock, title: `Add ${money(amount)} to your next installment?`,
        details: [...base, ['Method', 'Deferred to your next installment']],
        effects: [['note', `Nothing is paid now; ${money(amount)} is added to your next installment.`]],
        confirmLabel: 'Defer to next installment',
      },
    }[option];
    askConfirm({
      tone: 'confirm', eyebrow: 'Payment', irreversible: true, ...options,
      effects: [...options.effects, ['note', 'You can’t change the payment method afterwards.']],
    }, () => handleSettle(req._id, option));
  }

  async function loadRequests() {
    setLoading(true); setError('');
    try {
      const response = await fetch('/api/extra-hours/me', { credentials: 'include' });
      if (response.status === 401) return onSessionExpired();
      const result = await response.json();
      if (!response.ok) throw new Error(responseErrorMessage(response, result));
      setRequests(result.requests);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    // Returning from the payment gateway: confirm the outcome with the server, then tidy the URL.
    const params = new URLSearchParams(window.location.search);
    const outcome = params.get('gateway');
    const requestId = params.get('request');
    const sessionId = params.get('session_id');
    const tidyUrl = () => window.history.replaceState(null, '', window.location.pathname + window.location.hash);
    async function confirmGateway() {
      if (outcome === 'cancelled') {
        tidyUrl();
        setError('The card payment was cancelled on the gateway. Nothing was charged; you can choose a payment method again.');
        return;
      }
      if (outcome !== 'success' || !requestId || !sessionId) return;
      setProcessingId(requestId);
      try {
        const response = await fetch(`/api/extra-hours/${encodeURIComponent(requestId)}/gateway/confirm`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
          body: JSON.stringify({ sessionId }),
        });
        if (response.status === 401) return onSessionExpired();
        const result = await response.json();
        if (!response.ok) throw new Error(responseErrorMessage(response, result));
        setSuccessMessage('Payment confirmed by the gateway. Your extra hours are now paid.');
      } catch (err) {
        setError(err.message);
      } finally {
        tidyUrl();
        setProcessingId(null);
      }
    }
    confirmGateway().finally(loadRequests);
  }, []);

  const handleSettle = async (requestId, option) => {
    setProcessingId(requestId); setError(''); setSuccessMessage('');
    try {
      const response = await fetch(`/api/extra-hours/${requestId}/settle`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ settlementOption: option })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Payment failed.');
      // Card payments continue on the gateway's own checkout page.
      if (result.checkoutUrl) { window.location.assign(result.checkoutUrl); return; }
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
    } catch (err) { setError(withReason('The decision history could not be loaded', err)); }
  };

  if (loading) return <LoadingState label="Loading extra-hours requests" />;

  return (
    <section className="page-content">
      {confirmDialog}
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
              
              {/* Requirement 88: courses, credit hours, price per hour, subtotals and total cost. */}
              <div className="schedule-table-wrap">
                <table className="schedule-table extra-hours-breakdown">
                  <caption className="visually-hidden">Cost breakdown for the {req.term?.name || ''} extra-hours request</caption>
                  <thead>
                    <tr>
                      <th scope="col">Course</th>
                      <th scope="col">Type</th>
                      <th scope="col" className="numeric">Credit hours</th>
                      <th scope="col" className="numeric">Price per hour</th>
                      <th scope="col" className="numeric">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {req.courses.map((c) => (
                      <tr key={c._id}>
                        <td>{c.courseCode} - {c.courseName}</td>
                        <td>{c.isRepeat ? 'Repeat' : 'New'}</td>
                        <td className="numeric">{c.creditHours}</td>
                        <td className="numeric">{egp(c.creditHours ? c.costMinor / c.creditHours : 0)}</td>
                        <td className="numeric">{egp(c.costMinor)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row" colSpan={2}>Total</th>
                      <td className="numeric">{req.totalCreditHours ?? req.courses.reduce((sum, c) => sum + c.creditHours, 0)}</td>
                      <td />
                      <td className="numeric"><strong>{egp(req.totalCostMinor)}</strong></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <p className="record-meta">EGP 800 per credit hour for new courses, EGP 1,000 per credit hour for repeated courses.</p>

              {req.coordinatorNote && <p><strong>Coordinator Note:</strong> {req.coordinatorNote}</p>}

              {req.status === 'Awaiting Payment Choice' && (
                <div className="payment-choice">
                  <h4>Choose Payment Method</h4>
                  <div className="record-actions" style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <Button variant="primary" onClick={() => requestSettle(req, 'Wallet')} disabled={processingId === req._id}>Pay from Wallet</Button>
                    <Button variant="secondary" onClick={() => requestSettle(req, 'Gateway')} disabled={processingId === req._id}>Pay by card (gateway)</Button>
                    <Button onClick={() => requestSettle(req, 'Installment')} disabled={processingId === req._id}>Add to Next Installment</Button>
                  </div>
                </div>
              )}

              {/* Req 94: Receipt Generation */}
              {(req.status === 'Paid' || req.status === 'Deferred') && (
                <div className="payment-receipt">
                  <h4>{req.status === 'Deferred' ? 'Deferred-Payment Confirmation' : 'Payment Receipt'}</h4>
                  <p><strong>Status:</strong> {req.status === 'Paid' ? 'Paid in Full' : 'Deferred to Next Installment'}</p>
                  {req.status === 'Deferred' ? <>
                    {/* Requirement 92: the installment the charge was added to. */}
                    <p><strong>Installment:</strong> {req.installment?.label ?? 'Next university installment'}
                      {req.installment?.dueDate && ` (due ${new Date(req.installment.dueDate).toLocaleDateString()})`}</p>
                    <p><strong>Amount due:</strong> {egp(req.totalCostMinor)}</p>
                  </> : <>
                    <p><strong>Payment Method:</strong> {req.settlementOption === 'Gateway' ? 'Card (payment gateway)' : req.settlementOption}</p>
                    <p><strong>Amount:</strong> {egp(req.totalCostMinor)}</p>
                  </>}
                  <p><strong>Reference:</strong> {req.paymentReference || 'N/A'}</p>
                  <p><strong>{req.status === 'Deferred' ? 'Confirmation date' : 'Date'}:</strong> {new Date(req.settledAt ?? req.updatedAt).toLocaleString()}</p>
                  {req.appliedCourseCodes?.length > 0 && <p><strong>Added to your draft schedule:</strong> {req.appliedCourseCodes.join(', ')}</p>}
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