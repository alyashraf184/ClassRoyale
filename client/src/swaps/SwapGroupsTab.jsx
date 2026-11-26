import { Plus, X } from 'lucide-react';
import Button from '../components/Button.jsx';
import Dropdown from '../components/Dropdown.jsx';
import ScheduleGrid from './ScheduleGrid.jsx';

// Requirements 34-35: browse every eligible destination group's full weekly schedule, add the ones
// you would accept to a list, then submit one swap request for the whole list. Anyone currently in
// one of the listed groups can complete it. With an open request, the tab shows it instead.
export default function SwapGroupsTab({ data, selectedId, onSelect, list, onToggle, onRemove, busy, onSubmit, onWithdraw }) {
  const { destinations, currentGroup, request, term } = data;
  const selected = destinations.find((group) => String(group.id) === selectedId) ?? destinations[0];
  const inList = (group) => list.includes(String(group.id));
  const listed = destinations.filter(inList);
  const open = request?.status === 'Open' ? request : null;

  return <>
    <p className="swap-groups-description">
      {term?.name && <><strong>{term.name}</strong>{' · '}</>}
      Groups with the same registered subjects as yours. Look through their schedules and add every group you would accept.
    </p>
    <div className="swap-destination-controls">
      {selected && <div className="swap-destination-field">
        <label htmlFor="swap-destination-group">Destination group</label>
        <Dropdown id="swap-destination-group" value={String(selected.id)} onChange={(event) => onSelect(event.target.value)}>
          {destinations.map((group) => (
            <option key={group.id} value={group.id}>Group {group.groupNumber}{inList(group) ? ' · in your list' : ''}</option>
          ))}
        </Dropdown>
      </div>}
      <dl className="swap-current-group">
        <dt>Your current group</dt>
        <dd>{currentGroup ? `Group ${currentGroup}` : 'Unavailable'}</dd>
      </dl>
      {selected && !open && <div className="swap-destination-action">
        {inList(selected)
          ? <Button type="button" disabled={busy} onClick={() => onToggle(selected.id)}>
            <X size={15} aria-hidden="true" /> Remove Group {selected.groupNumber} from my list
          </Button>
          : <Button type="button" variant="primary" disabled={busy} onClick={() => onToggle(selected.id)}>
            <Plus size={15} aria-hidden="true" /> Add Group {selected.groupNumber} to my list
          </Button>}
      </div>}
    </div>

    {/* The list being built, or the request already open. */}
    <section className="swap-request-list" aria-labelledby="swap-request-list-heading">
      {open ? <>
        <div className="swap-request-list-heading">
          <h2 id="swap-request-list-heading">Your open swap request</h2>
          <Button type="button" variant="danger-outline" disabled={busy} onClick={onWithdraw}>{busy ? 'Withdrawing…' : 'Withdraw request'}</Button>
        </div>
        <p>Submitted {request.requestedAt ? new Date(request.requestedAt).toLocaleString() : ''}. Anyone currently in one of these groups can complete it:</p>
        <ul className="swap-request-chips">
          {(request.desiredGroups ?? []).map((group) => <li key={String(group.id)}>Group {group.groupNumber}</li>)}
        </ul>
        <p className="swap-request-note">To change the groups, withdraw this request and submit a new one.</p>
      </> : <>
        <div className="swap-request-list-heading">
          <h2 id="swap-request-list-heading">Your desired groups ({listed.length})</h2>
          <Button type="button" variant="primary" disabled={busy || !listed.length} onClick={() => onSubmit(listed.map((group) => String(group.id)))}>
            {busy ? 'Submitting…' : `Submit swap request${listed.length ? ` (${listed.length} group${listed.length === 1 ? '' : 's'})` : ''}`}
          </Button>
        </div>
        {listed.length ? (
          <ul className="swap-request-chips">
            {listed.map((group) => (
              <li key={String(group.id)}>
                <button type="button" className="swap-chip-label" onClick={() => onSelect(String(group.id))}
                  aria-label={`Show Group ${group.groupNumber}'s schedule`}>Group {group.groupNumber}</button>
                <button type="button" className="swap-chip-remove" disabled={busy} onClick={() => onRemove(group.id)}
                  aria-label={`Remove Group ${group.groupNumber} from my list`} title="Remove from list">
                  <X size={14} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="swap-request-note">No groups yet. Pick a group above, check its schedule, then add it to your list.</p>}
      </>}
    </section>

    {selected ? <>
      <h2 className="swap-schedule-heading">Group {selected.groupNumber} weekly schedule</h2>
      <ScheduleGrid courses={selected.courses} />
    </> : <p role="status">No eligible destination groups are available.</p>}
  </>;
}
