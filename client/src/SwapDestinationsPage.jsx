import useNavigationState from './hooks/useNavigationState.js';
import LoadingState from './components/LoadingState.jsx';
import Button from './components/Button.jsx';
import Dropdown from './components/Dropdown.jsx';
import { useEffect, useState } from 'react';
import ScheduleGrid from './swaps/ScheduleGrid.jsx';
import './swaps/swaps.css';
export default function SwapDestinationsPage({ onBack, onSessionExpired }) {
  const [data, setData] = useState(null), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useNavigationState(''), [refresh, setRefresh] = useState(0);
  const [actionError, setActionError] = useState(''), [actionLoading, setActionLoading] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true); setError('');
      try {
        const response = await fetch('/api/student-schedule/me/swap-destinations', { credentials: 'include', signal: controller.signal });
        if (response.status === 401) { onSessionExpired(); return; }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Unable to load destinations.');
        // Older swap responses omit the group that My Schedule already provides.
        if (result.currentGroup === undefined) {
          const current = await fetch('/api/student-schedule/me/current', { credentials: 'include', signal: controller.signal }).catch(() => null);
          if (current?.status === 401) { onSessionExpired(); return; }
          if (current?.ok) result.currentGroup = (await current.json()).schedule?.groupNumber;
        }
        if (!controller.signal.aborted) setData(result);
      } catch (failure) { if (!controller.signal.aborted) setError(failure.message); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load(); return () => controller.abort();
  }, [refresh]);
  const selected = data?.destinations.find((group) => String(group.id) === selectedId) || data?.destinations[0];
  async function updateRequest() {
    const withdrawing = Boolean(data.request);
    setActionLoading(true);
    setActionError('');
    try {
      const response = await fetch('/api/student-schedule/me/swap-destinations', {
        credentials: 'include',
        ...(withdrawing ? { method: 'DELETE' } : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ destinationTemplateId: selected.id }),
        }),
      });
      if (response.status === 401) { onSessionExpired(); return; }
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || (withdrawing ? 'Unable to withdraw the request.' : 'Unable to submit the request.'));
      setRefresh((value) => value + 1);
    } catch (failure) {
      setActionError(failure.message);
    } finally {
      setActionLoading(false);
    }
  }

  return <section className="student-schedule-page swap-destinations-page">
    <header className="swap-destinations-heading">
      <div>
        <h1>Swap groups</h1>
        <p>{data?.term.name && <><strong>{data.term.name}</strong>{' · '}</>}Groups with the same registered subjects as yours.</p>
      </div>
      <Button variant="quiet" onClick={onBack}>Back to overview</Button>
    </header>
    {loading ? <LoadingState label="Loading destination schedules" /> : error ? <div role="alert"><p>{error}</p><Button onClick={() => setRefresh((value) => value + 1)}>Try again</Button></div> : <>
      <div className="swap-destination-controls">
        {selected && <div className="swap-destination-field">
          <label htmlFor="swap-destination-group">Destination group</label>
          <Dropdown id="swap-destination-group" value={String(selected.id)} onChange={(event) => setSelectedId(event.target.value)}>
            {data.destinations.map((group) => (
              <option key={String(group.id)} value={String(group.id)}>Group {group.groupNumber}</option>
            ))}
          </Dropdown>
        </div>}
        <dl className="swap-current-group">
          <dt>Your current group</dt>
          <dd>{data.currentGroup ? 'Group ' + data.currentGroup : 'Unavailable'}</dd>
        </dl>
        {(selected || data.request) && <div className="swap-destination-action">
          {data.request && <span role="status">Request status: <strong>{data.request.status === 'open' ? 'Open' : data.request.status}</strong></span>}
          <Button variant={data.request ? 'danger-outline' : 'primary'} disabled={actionLoading} onClick={updateRequest}>
            {data.request
              ? (actionLoading ? 'Withdrawing…' : 'Withdraw request')
              : (actionLoading ? 'Submitting…' : 'Submit swap request')}
          </Button>
        </div>}
      </div>
      {actionError && <p role="alert">{actionError}</p>}
      {selected ? <>
        <h2 className="swap-schedule-heading">Group {selected.groupNumber} weekly schedule</h2>
        <ScheduleGrid courses={selected.courses} />
      </> : <p role="status">No eligible destination groups are available.</p>}
    </>}
  </section>;
}
