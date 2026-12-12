import { useEffect, useState } from 'react';
import Button from '../components/Button.jsx';
import './swapMatchAlerts.css';

export default function SwapMatchAlertsPanel({ onSessionExpired }) {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    fetch('/api/swap-match-alerts/me', { credentials: 'include', signal: controller.signal })
      .then(async (response) => {
        if (response.status === 401) { onSessionExpired(); return; }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Unable to load swap alerts.');
        setStatus(result);
      }).catch((failure) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [onSessionExpired, refresh]);

  async function toggle() {
    setBusy(true); setError(''); setMessage('');
    try {
      const response = await fetch('/api/swap-match-alerts/me', { method: 'PUT', credentials: 'include',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: !status.enabled }) });
      if (response.status === 401) { onSessionExpired(); return; }
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to save swap alerts.');
      setStatus(result);
      setMessage(result.enabled ? 'Email alerts enabled. Matching is checked every minute.' : 'Email alerts turned off.');
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  return <section className="swap-match-alerts" aria-labelledby="swap-match-alerts-heading">
    <div>
      <h2 id="swap-match-alerts-heading">Swap Match Alerts</h2>
      <p>Get an email at your GUC address when an open request matches your current group, subjects and cohort.</p>
      <p className="swap-match-alerts-note">We check every minute while swaps are open. Alerts do not reserve a swap; availability is checked again when you accept.</p>
    </div>
    {status && <Button type="button" disabled={busy} aria-pressed={status.enabled} onClick={toggle}>
      {busy ? 'Saving…' : status.enabled ? 'Turn off email alerts' : 'Enable email alerts'}
    </Button>}
    {!status && !error && <p role="status">Loading alert settings…</p>}
    {error && <div role="alert">{error} <Button type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</Button></div>}
    {message && <p role="status">{message}</p>}
    {status?.enabled && status.deliveryFailed && <p role="status">An alert could not be delivered. We’ll retry automatically while the match is available.</p>}
    {status?.lastSentAt && <p className="swap-match-alerts-note">Last email sent: {new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' }).format(new Date(status.lastSentAt))} (Cairo time)</p>}
  </section>;
}
