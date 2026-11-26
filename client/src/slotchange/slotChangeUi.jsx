import { ArrowRight, CircleCheck, Clock, MapPin, TriangleAlert } from 'lucide-react';
import { responseErrorMessage } from '../utils/apiErrors.js';
import { meetingsFor } from '../swaps/ScheduleGrid.jsx';
import './slotChange.css';

// Shared pieces of the slot-change pages (requirements 40-48).
export async function call(path, onSessionExpired, options = {}) {
  const response = await fetch(path, { credentials: 'include', ...options,
    headers: options.body ? { 'Content-Type': 'application/json', ...options.headers } : options.headers });
  if (response.status === 401) { onSessionExpired?.(); throw new Error('Your session has expired.'); }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(responseErrorMessage(response, result));
  return result;
}

export const STATUS_LABEL = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', withdrawn: 'Withdrawn' };
export const COMPONENT_LABEL = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab' };
export const COMPONENTS = ['lecture', 'tutorial', 'lab'];

const shortTime = (time) => String(time ?? '').replace(/^0/, '');
const DAY_SHORT = { Saturday: 'Sat', Sunday: 'Sun', Monday: 'Mon', Tuesday: 'Tue', Wednesday: 'Wed', Thursday: 'Thu', Friday: 'Fri' };
export const meetingText = (meeting, { room = true } = {}) =>
  `${DAY_SHORT[meeting.day] ?? meeting.day} ${shortTime(meeting.startTime)}–${shortTime(meeting.endTime)}${room && meeting.room ? ` · ${meeting.room}` : ''}`;
export const slotText = (slot) => (slot ? `Group ${slot.groupNumber} · ${meetingsFor(slot).map((m) => meetingText(m, { room: false })).join(', ')}` : '—');

export function StatusPill({ status }) {
  return <span className={`sc-status is-${status}`}>{STATUS_LABEL[status] ?? status}</span>;
}

export function ComponentTag({ type }) {
  return <span className={`sc-component is-${type}`}>{COMPONENT_LABEL[type] ?? type}</span>;
}

// A group's number and weekly meetings as a small card.
export function SlotCard({ slot, label, tone = 'current' }) {
  if (!slot) return null;
  return (
    <div className={`sc-slot is-${tone}`}>
      {label && <span className="sc-slot-label">{label}</span>}
      <strong className="sc-slot-group">Group {slot.groupNumber}</strong>
      <ul className="sc-slot-meetings">
        {meetingsFor(slot).map((meeting, index) => (
          <li key={index}>
            <span><Clock size={13} aria-hidden="true" /> {meeting.day} {shortTime(meeting.startTime)}–{shortTime(meeting.endTime)}</span>
            {meeting.room && <span className="sc-slot-room"><MapPin size={13} aria-hidden="true" /> {meeting.room}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SlotMove({ from, to }) {
  return (
    <div className="sc-move">
      <SlotCard slot={from} label="From" tone="current" />
      <ArrowRight className="sc-move-arrow" size={20} aria-label="moved to" />
      <SlotCard slot={to} label="To" tone="new" />
    </div>
  );
}

export const formatDate = (value) => (value ? new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const formatDateTime = (value) => (value ? new Date(value).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
export function relativeDay(value) {
  if (!value) return '';
  const days = Math.floor((Date.now() - new Date(value).getTime()) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return formatDate(value);
}

// One alternative group as a selectable card: meetings, a seat meter and its clash status.
// `multiple` makes it a checkbox (the student picks every group they would accept), otherwise a
// radio (staff pick the one replacement). Full or clashing groups cannot be picked.
export function GroupOption({ group, selected = false, onToggle, multiple = false, readOnly = false, busy = false, badge = null }) {
  const usable = group.hasSeats && group.clashFree;
  const used = group.maxCapacity ? Math.min(100, Math.round((group.assignedCount / group.maxCapacity) * 100)) : 100;
  const className = ['sc-alternative', selected && 'is-chosen', !usable && 'is-unavailable', multiple && 'is-multiple'].filter(Boolean).join(' ');
  const seats = group.hasSeats ? `${group.remainingSeats} of ${group.maxCapacity} seats left` : `Full (${group.maxCapacity} seats)`;
  return (
    <button type="button" role={readOnly ? undefined : multiple ? 'checkbox' : 'radio'} aria-checked={readOnly ? undefined : selected}
      className={className}
      disabled={readOnly || !usable || busy} onClick={onToggle}>
      <span className="sc-alternative-head">
        <strong>Group {group.groupNumber}</strong>
        {badge && <span className="sc-alternative-badge">{badge}</span>}
        {!readOnly && usable && <span className="sc-alternative-check" aria-hidden="true">{selected && <CircleCheck size={18} />}</span>}
      </span>
      <span className="sc-alternative-times">{group.meetings.map((m, i) => <span key={i}>{meetingText(m)}</span>)}</span>
      <span className="sc-seats">
        <span className="sc-seats-bar" aria-hidden="true"><span style={{ width: `${used}%` }} className={group.hasSeats ? '' : 'is-full'} /></span>
        <span>{seats}</span>
      </span>
      <span className={`sc-clash-line ${group.clashFree ? 'is-ok' : 'is-clash'}`}>
        {group.clashFree ? <><CircleCheck size={14} aria-hidden="true" /> Fits the schedule</>
          : <><TriangleAlert size={14} aria-hidden="true" /> Clashes with {group.clashes.map((c) => `${c.courseCode} ${c.type}`).join(', ')}</>}
      </span>
    </button>
  );
}

// Groups that can be picked first, then full or clashing ones; each in group-number order.
export const usableFirst = (groups = []) => [...groups].sort((a, b) => Number(b.hasSeats && b.clashFree) - Number(a.hasSeats && a.clashFree));
