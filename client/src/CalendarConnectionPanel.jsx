import Button from './components/Button.jsx';
import { useEffect, useState } from 'react';

export default function CalendarConnectionPanel() {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);

  async function loadStatus() {
    const response = await fetch('/api/calendar/status', { credentials: 'include' });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Unable to load calendar status.');
    setStatus(result);
  }

  useEffect(() => {
    loadStatus().catch((loadError) => setError(loadError.message));
  }, []);

  async function runAction(action) {
    setWorking(true);
    setError('');
    try {
      const response = await action();
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Calendar action failed.');
      await loadStatus();
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setWorking(false);
    }
  }

  if (!status && !error) return <p className="profile-status" data-loading-placeholder role="status">Loading calendar connection…</p>;

  return (
    <section className="profile-section calendar-connection-section" aria-labelledby="calendar-connection-heading">
      <h2 id="calendar-connection-heading">University schedule calendar</h2>
      <p>Connect Google Calendar to synchronize your processed schedule as recurring events in a dedicated calendar.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      {status?.connected ? (
        <>
          <p className="profile-status">Connected to Google Calendar ({status.account}).</p>
          {status.lastSyncedAt && <p className="profile-status">Last synchronized: {new Date(status.lastSyncedAt).toLocaleString()}</p>}
          <div className="profile-section-actions">
            <Button type="button" disabled={working} onClick={() => runAction(() => fetch('/api/calendar/sync', { method: 'POST', credentials: 'include' }))}>Sync now</Button>
            <Button variant="danger-outline" type="button" disabled={working} onClick={() => runAction(() => fetch('/api/calendar', { method: 'DELETE', credentials: 'include' }))}>Disconnect</Button>
          </div>
        </>
      ) : (
        <Button type="button" onClick={() => { window.location.href = '/api/calendar/google/connect'; }}>Connect Google Calendar</Button>
      )}
    </section>
  );
}
