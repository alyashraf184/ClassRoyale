import Button from '../components/Button.jsx';
import Dropdown from '../components/Dropdown.jsx';
import ScheduleGrid from './ScheduleGrid.jsx';

export default function SwapGroupsTab({ data, selectedId, onSelect, busy, onSubmit, onWithdraw }) {
  const { destinations, currentGroup, request, term } = data;
  const selected = destinations.find((group) => String(group.id) === selectedId) ?? destinations[0];
  return <>
    <p className="swap-groups-description">{term?.name && <><strong>{term.name}</strong>{' · '}</>}Groups with the same registered subjects as yours.</p>
    <div className="swap-destination-controls">
      {selected && <div className="swap-destination-field">
        <label htmlFor="swap-destination-group">Destination group</label>
        <Dropdown id="swap-destination-group" value={String(selected.id)} onChange={(event) => onSelect(event.target.value)}>
          {destinations.map((group) => <option key={group.id} value={group.id}>Group {group.groupNumber}</option>)}
        </Dropdown>
      </div>}
      <dl className="swap-current-group">
        <dt>Your current group</dt>
        <dd>{currentGroup ? `Group ${currentGroup}` : 'Unavailable'}</dd>
      </dl>
      {(selected || request) && <div className="swap-destination-action">
        {request && <span role="status">Request status: <strong>{request.status}</strong></span>}
        {request
          ? <Button variant="danger-outline" disabled={busy} onClick={onWithdraw}>{busy ? 'Withdrawing…' : 'Withdraw request'}</Button>
          : <Button variant="primary" disabled={busy} onClick={() => onSubmit(selected.id)}>{busy ? 'Submitting…' : 'Submit swap request'}</Button>}
      </div>}
    </div>
    {selected ? <>
      <h2 className="swap-schedule-heading">Group {selected.groupNumber} weekly schedule</h2>
      <ScheduleGrid courses={selected.courses} />
    </> : <p role="status">No eligible destination groups are available.</p>}
  </>;
}
