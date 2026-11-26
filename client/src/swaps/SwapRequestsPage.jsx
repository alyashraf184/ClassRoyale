import ConfirmDialog from '../components/ConfirmDialog.jsx';
import { responseErrorMessage } from '../utils/apiErrors.js';
import { ArrowLeftRight } from 'lucide-react';
import Button from '../components/Button.jsx';
import useNavigationState from '../hooks/useNavigationState.js';
import { useCallback, useEffect, useState } from 'react';
import ScheduleGrid from './ScheduleGrid.jsx';
import SwapGroupsTab from './SwapGroupsTab.jsx';
import './swaps.css';

// Requirements 35-39: swap requests for Normal Students.
async function call(path, options, onSessionExpired) {
  const response = await fetch(path, { credentials: 'include', ...options });
  if (response.status === 401) { onSessionExpired(); throw new Error('Your session has expired.'); }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(responseErrorMessage(response, result));
  return result;
}
const dateText = (value) => (value ? new Date(value).toLocaleString() : '');
const destinationsPath = '/api/student-schedule/me/swap-destinations';

export default function SwapRequestsPage({ activeTab, onTabChange, onBack, onSessionExpired }) {
  const [swapTarget, setSwapTarget] = useState(null);
  const [selectedGroupId, setSelectedGroupId] = useNavigationState('');
  const [destinationError, setDestinationError] = useState('');
  const [destinations, setDestinations] = useState(null), [eligible, setEligible] = useState([]), [mine, setMine] = useState([]);
  const [chosen, setChosen] = useState([]), [message, setMessage] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false), [loading, setLoading] = useState(true), [previewId, setPreviewId] = useNavigationState('');

  const load = useCallback(async () => {
    setError(''); setDestinationError(''); setLoading(true);
    await Promise.all([
      Promise.all([call('/api/swap-requests/mine', {}, onSessionExpired), call('/api/swap-requests/eligible', {}, onSessionExpired)])
        .then(([own, open]) => { setMine(own.requests); setEligible(open.requests); })
        .catch((failure) => setError(failure.message)),
      call(destinationsPath, {}, onSessionExpired).then(async (data) => {
        if (data.currentGroup === undefined) {
          const current = await call('/api/student-schedule/me/current', {}, onSessionExpired).catch(() => null);
          data.currentGroup = current?.schedule?.groupNumber;
        }
        setDestinations(data);
      }).catch((failure) => { setDestinations(null); setDestinationError(failure.message); }),
    ]);
    setLoading(false);
  }, [onSessionExpired]);
  useEffect(() => { void load(); }, [load]);

  async function act(path, body, success, method = 'POST') {
    setBusy(true); setError(''); setMessage('');
    try { await call(path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }, onSessionExpired); setMessage(success); setChosen([]); await load(); }
    catch (failure) { setError(failure.message); } finally { setBusy(false); }
  }
  const hasOpen = destinations?.request || mine.some((request) => request.status === 'Open' && request.role === 'submitted');
  const preview = destinations?.destinations?.find((group) => String(group.id) === previewId);
  const tabs = [['request', 'Request a swap'], ['groups', 'Swap groups'], ['eligible', `Open requests for my group (${eligible.length})`], ['mine', 'My swap requests']];
  const tab = tabs.some(([key]) => key === activeTab) ? activeTab : 'request';

  return <section className="student-schedule-page">
    {swapTarget && <ConfirmDialog tone="confirm" icon={ArrowLeftRight} eyebrow="Complete swap" irreversible
      title={`Move to Group ${swapTarget.currentGroup}?`}
      details={[['Your new group', `Group ${swapTarget.currentGroup}`], ['Requested', dateText(swapTarget.submittedAt)]]}
      effects={[
        ['note', 'Your whole timetable and the other student’s change immediately.'],
        ['kept', 'Your registered courses stay exactly the same.'],
      ]}
      confirmLabel="Complete swap" cancelLabel="Keep my schedule"
      onDismiss={() => setSwapTarget(null)} onConfirm={() => {
        setSwapTarget(null);
        void act(`/api/swap-requests/${swapTarget.id}/complete`, null, 'Swap completed. Your schedule has changed.');
      }} />}
    <div className="page-heading-row"><h1>Swap requests</h1><Button variant="quiet" type="button" onClick={onBack}>Back to overview</Button></div>
    <div className="swap-tabs" role="tablist" aria-label="Schedule swap views">
      {tabs.map(([key, label]) =>
        <button key={key} id={`swap-tab-${key}`} type="button" role="tab" aria-selected={tab === key}
          aria-controls="swap-panel" tabIndex={tab === key ? 0 : -1} onClick={() => onTabChange(key)}
          onKeyDown={(event) => {
            const tabs = [...event.currentTarget.parentElement.querySelectorAll('[role="tab"]')];
            const index = tabs.indexOf(event.currentTarget);
            const count = tabs.length;
            const next = { ArrowLeft: (index + count - 1) % count, ArrowRight: (index + 1) % count, Home: 0, End: count - 1 }[event.key];
            if (next === undefined) return;
            event.preventDefault();
            tabs[next].focus();
            tabs[next].click();
          }}>{label}</button>)}
    </div>
    {error && <p role="alert">{error}</p>}{message && <p role="status">{message}</p>}

    <div id="swap-panel" role="tabpanel" aria-labelledby={`swap-tab-${tab}`} tabIndex={0}>
    {loading && <p className="page-loading-state" role="status">Loading…</p>}
    {!loading && destinationError && (tab === 'groups' || tab === 'request') && <div role="alert">
      <p>{destinationError}</p><Button onClick={load}>Try again</Button>
    </div>}
    {!loading && tab === 'groups' && destinations && <SwapGroupsTab data={destinations} selectedId={selectedGroupId}
      onSelect={setSelectedGroupId} busy={busy}
      onSubmit={(id) => act(destinationsPath, { destinationTemplateId: id }, 'Swap request submitted.')}
      onWithdraw={() => act(destinationsPath, null, 'Swap request withdrawn.', 'DELETE')} />}
    {!loading && tab === 'request' && destinations && (hasOpen ? <p>You already have an open swap request. Withdraw it from “My swap requests” to submit a new one.</p>
      : !destinations.destinations.length ? <p role="status">No eligible destination groups are available.</p> : <>
        <p>Select every group you would accept. Anyone currently in one of these groups can complete the swap.</p>
        <div className="swap-checks">{destinations.destinations.map((group) => <label key={String(group.id)}>
          <input type="checkbox" checked={chosen.includes(String(group.id))} onChange={(event) => setChosen((current) => (event.target.checked ? [...current, String(group.id)] : current.filter((value) => value !== String(group.id))))} />
          Group {group.groupNumber} <Button type="button" onClick={() => setPreviewId(previewId === String(group.id) ? '' : String(group.id))}>{previewId === String(group.id) ? 'Hide schedule' : 'View schedule'}</Button></label>)}</div>
        {preview && <ScheduleGrid courses={preview.courses} />}
        <Button variant="primary" type="button" disabled={busy || !chosen.length} onClick={() => act('/api/swap-requests', { desiredGroups: chosen }, 'Swap request submitted.')}>Submit swap request</Button>
      </>)}

    {!loading && tab === 'eligible' && (!eligible.length ? <p role="status">No open swap requests currently match your group.</p> : eligible.map((request) => <article className="swap-card" key={String(request.id)}>
      <header><h2>Student in Group {request.currentGroup}</h2><Button variant="primary" type="button" disabled={busy} onClick={() => setSwapTarget(request)}>Complete swap</Button></header>
      <p className="swap-request-description">This student wants to swap into your group. You would move to Group {request.currentGroup}.</p>
      <div className="swap-schedule-date">Submitted {dateText(request.submittedAt)}</div>
      <ScheduleGrid courses={request.courses} />
    </article>))}

    {!loading && tab === 'mine' && (!mine.length ? <p role="status">You have no swap requests.</p> : mine.map((request) => <article className="swap-card" key={`${request.role}-${String(request.id)}`}>
      <header><h2>{request.role === 'completed-by-me' ? `Swap completed: you moved from Group ${request.completedGroup} to Group ${request.currentGroup}` : `From Group ${request.currentGroup}`}</h2><span className="swap-status">{request.role === 'completed-by-me' ? 'Completed' : request.status}</span></header>
      {request.role === 'submitted' && <p>Desired groups: {request.desiredGroups.map((group) => group.groupNumber).join(', ')}</p>}
      {request.status === 'Completed' && request.role === 'submitted' && <p>Completed {dateText(request.completedAt)}; you are now in Group {request.completedGroup}.</p>}
      <p>Submitted {dateText(request.submittedAt)}{request.withdrawnAt ? ` · Withdrawn ${dateText(request.withdrawnAt)}` : ''}{request.expiredAt ? ` · Expired ${dateText(request.expiredAt)}` : ''}</p>
      {request.role === 'submitted' && request.status === 'Open' && <div className="swap-actions"><Button variant="danger-outline" type="button" disabled={busy} onClick={() => act(`/api/swap-requests/${request.id}/withdraw`, null, 'Swap request withdrawn.')}>Withdraw request</Button></div>}
    </article>))}
    </div>
  </section>;
}
