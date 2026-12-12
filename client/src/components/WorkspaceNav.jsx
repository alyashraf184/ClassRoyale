import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight, BookOpen, CalendarDays, CalendarRange, ClipboardList, CreditCard, FileClock,
  GraduationCap, History, Inbox, LayoutDashboard, LayoutGrid, Library, ListChecks, Menu, Receipt,
  UserCog, Users, X,
} from 'lucide-react';

const overview = ['home', 'Overview', LayoutDashboard];
const schedule = ['schedule', 'My schedule', CalendarDays];
const deadlines = ['deadlines', 'Deadline Rescue Center', CalendarRange];
const priorityBox = ['advisor-priority', 'Advisor Priority Box', ListChecks];
const sandbox = ['semester-sandbox', 'Semester Sandbox', CalendarDays];
const extraHours = ['request-extra-hours', 'Request extra hours', FileClock];
const staffChanges = ['staff-slot-changes', 'Slot-change requests', ClipboardList];

const workspaces = {
  normal_student: [
    ['Schedule', [overview, schedule, deadlines, sandbox, ['swap-requests', 'Swap requests', ArrowLeftRight]]],
  ],
  advising_student: [
    ['Schedule', [overview, schedule, deadlines, sandbox, ['scheduling-preferences', 'Scheduling preferences', ClipboardList], ['slot-changes', 'Slot-change requests', ArrowLeftRight]]],
    ['Academic record', [['academic-history', 'Academic history', History], ['graduation-plan', 'Graduation plan', GraduationCap], ['exit-exam-status', 'Exit-exam requests', FileClock]]],
    ['Finance', [['wallet', 'My wallet', CreditCard], ['student-extra-hours', 'Extra-hours payments', FileClock]]],
  ],
  teaching_assistant: [['Teaching', [overview]]],
  advisor: [
    ['Advising', [overview, priorityBox, sandbox, ['advising-students', 'Student directory', Users], ['my-graduation-plans', 'Graduation plans', GraduationCap]]],
    ['Requests', [staffChanges, extraHours]],
  ],
  // Coordinators: daily views on their own, the rest grouped into pages with tabs (StaffWorkspace).
  coordinator: [
    ['Coordination', [overview, priorityBox, sandbox, ['workflow-dashboard', 'Pending work', ListChecks], ['students', 'Student directory', Users]]],
    ['Decisions', [['requests', 'Requests', Inbox]]],
    ['Setup', [['advisors', 'Advisors', UserCog], ['standard-schedules', 'Standard schedules', CalendarRange]]],
    ['Records', [['records', 'Records', Receipt]]],
  ],
  // Administrators: every page directly in the sidebar.
  administrator: [
    ['Administration', [overview, ['students', 'Student directory', Users]]],
    ['Academic setup', [['terms', 'Academic terms', CalendarRange], ['courses', 'Course catalogue', Library], ['course-offerings', 'Course offerings', LayoutGrid]]],
    ['Records', [['financial-records', 'Financial records', Receipt], ['activity-history', 'Activity history', History]]],
  ],
};

// The icon each destination uses in the sidebar, so other entry points (the home overview)
// show the same symbol for the same place. Profile lives in the account menu.
const iconByDestination = new Map([
  ...Object.values(workspaces).flat().flatMap(([, items]) => items).map(([id, , Icon]) => [id, Icon]),
  ['profile', BookOpen],
]);
export function destinationIcon(id) {
  return iconByDestination.get(id) ?? LayoutDashboard;
}

export default function WorkspaceNav({ role, view, onNavigate, onProfile }) {
  const [expanded, setExpanded] = useState(false);
  const toggle = useRef(null);
  useEffect(() => setExpanded(false), [view, role]);

  function go(destination) {
    setExpanded(false);
    if (destination === 'profile') onProfile();
    else onNavigate(destination);
  }

  function item([id, label, Icon]) {
    return <button key={id} type="button" className="nav-item" onClick={() => go(id)}
      aria-current={view === id ? 'page' : undefined}>
      <Icon size={17} strokeWidth={1.7} aria-hidden="true" />{label}
    </button>;
  }

  return <aside className="workspace-nav" onKeyDown={(event) => {
    if (expanded && event.key === 'Escape') {
      setExpanded(false);
      toggle.current?.focus();
    }
  }}>
    <button type="button" ref={toggle} className="workspace-toggle" aria-expanded={expanded}
      aria-controls="workspace-links" onClick={() => setExpanded(!expanded)}>
      {expanded ? <X size={18} /> : <Menu size={18} />} Workspace menu
    </button>
    <nav id="workspace-links" className={expanded ? 'is-open' : ''} aria-label="Primary navigation">
      {(workspaces[role] || []).map(([label, items]) => <div className="nav-group" key={label}>
        <h2>{label}</h2>
        {items.map(item)}
      </div>)}
      <div className="nav-account">{item(['profile', 'My profile', BookOpen])}</div>
    </nav>
  </aside>;
}
