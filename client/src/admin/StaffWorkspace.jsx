import { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import Button from '../components/Button.jsx';
import { transitionNavigation } from '../hooks/useNavigationState.js';
import StudentsPage from './StudentsPage.jsx';
import TermsPage from './TermsPage.jsx';
import CoursesPage from './CoursesPage.jsx';
import CourseOfferingsPage from './CourseOfferingsPage.jsx';
import FinancialRecordsPage from './FinancialRecordsPage.jsx';
import ActivityHistorySearchPage from './ActivityHistorySearchPage.jsx';
import WorkflowDashboardPage from './WorkflowDashboardPage.jsx';
import MandatoryCourseRemovalRequestsPage from './MandatoryCourseRemovalRequestsPage.jsx';
import ExitExamRequestsPage from './ExitExamRequestsPage.jsx';
import GraduationPlansPage from './GraduationPlansPage.jsx';
import AdvisorsPage from './AdvisorsPage.jsx';
import StandardSchedulesPage from './StandardSchedulesPage.jsx';
import ExtraHoursApprovalsPage from './ExtraHoursApprovalsPage.jsx';
import StaffSlotChangePage from '../slotchange/StaffSlotChangePage.jsx';
import './admin.css';

// Administrators get one sidebar entry per page. Coordinators keep Pending work and the student
// directory as their own entries and reach the rest through grouped pages with horizontal tabs.
const section = (id, label, Component, action = null) => ({ id, label, Component, action });
const single = (title, Component) => ({ title, tabs: [section('main', title, Component)] });

// The two tabs of the coordinator's Standard schedules page.
const ScheduleTemplatesTab = (props) => <StandardSchedulesPage {...props} part="templates" />;
const ScheduleAssignmentTab = (props) => <StandardSchedulesPage {...props} part="assign" />;

const WORKSPACES = {
  administrator: {
    students: single('Student directory', StudentsPage),
    terms: single('Academic terms', TermsPage),
    courses: single('Course catalogue', CoursesPage),
    'course-offerings': single('Course offerings', CourseOfferingsPage),
    'financial-records': single('Financial records', FinancialRecordsPage),
    'activity-history': single('Activity history', ActivityHistorySearchPage),
  },
  coordinator: {
    'workflow-dashboard': single('Pending work', WorkflowDashboardPage),
    students: single('Student directory', StudentsPage),
    requests: {
      title: 'Requests',
      tabs: [
        section('slot-changes', 'Slot changes', StaffSlotChangePage),
        section('removals', 'Removals', MandatoryCourseRemovalRequestsPage),
        section('exit-exams', 'Exit exams', ExitExamRequestsPage),
        section('graduation-plans', 'Graduation plans', GraduationPlansPage),
        section('extra-hours', 'Extra hours', ExtraHoursApprovalsPage,
          { label: 'New extra-hours request', path: 'request-extra-hours' }),
      ],
    },
    // Separate pages: advisors serve advising students; standard schedules serve normal students.
    advisors: single('Advisors', AdvisorsPage),
    'standard-schedules': {
      title: 'Standard schedules',
      tabs: [
        section('templates', 'Manage schedules', ScheduleTemplatesTab),
        section('assign', 'Assign students', ScheduleAssignmentTab),
      ],
    },
    records: {
      title: 'Records',
      tabs: [
        section('financial-records', 'Financial records', FinancialRecordsPage),
        section('activity-history', 'Activity history', ActivityHistorySearchPage),
      ],
    },
  },
};

// Older addresses (and links elsewhere in the app) that now live inside these pages.
const ALIASES = {
  normal_student: { 'swap-destinations': 'swap-requests/groups' },
  administrator: { admin: 'students' },
  coordinator: {
    admin: 'workflow-dashboard',
    'staff-slot-changes': 'requests/slot-changes',
    'extra-hours-approvals': 'requests/extra-hours',
    // The former "Advising setup" tabs.
    'advising-setup': 'advisors',
    'advising-setup/advisors': 'advisors',
    'advising-setup/standard-schedules': 'standard-schedules',
  },
};

export function canonicalPath(role, path) {
  const full = String(path || '');
  const [view] = full.split('/');
  return ALIASES[role]?.[full] ?? ALIASES[role]?.[view] ?? path;
}

export function hasStaffWorkspace(role, view) {
  return Boolean(WORKSPACES[role]?.[view]);
}

const tabFromHash = (view) => {
  const [first, second] = window.location.hash.slice(2).split('/');
  return first === view ? second : undefined;
};
const storageKey = (view) => `classroyale-tab:${view}`;
function rememberedTab(view) {
  try { return window.sessionStorage.getItem(storageKey(view)) ?? undefined; } catch { return undefined; }
}

export default function StaffWorkspace({ role, view, onNavigate, onSessionExpired }) {
  const workspace = WORKSPACES[role][view];
  const { tabs } = workspace;
  const valid = (id) => tabs.some((tab) => tab.id === id);
  const [tabId, setTabId] = useState(() => [tabFromHash(view), rememberedTab(view)].find(valid) ?? tabs[0].id);
  const tabRefs = useRef(new Map());
  const active = tabs.find((tab) => tab.id === tabId) ?? tabs[0];
  const hasTabs = tabs.length > 1;

  // Keep the address in step with the open tab, so Back, Forward and refresh restore it.
  useEffect(() => {
    if (hasTabs && tabFromHash(view) !== active.id) window.history.replaceState(null, '', `#/${view}/${active.id}`);
  }, [hasTabs, view, active.id]);
  useEffect(() => {
    const fromHistory = () => {
      const fromAddress = tabFromHash(view);
      if (valid(fromAddress)) setTabId(fromAddress);
    };
    window.addEventListener('hashchange', fromHistory);
    return () => window.removeEventListener('hashchange', fromHistory);
  });
  useEffect(() => {
    tabRefs.current.get(active.id)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [active.id]);

  function open(id) {
    if (id === active.id) return;
    try { window.sessionStorage.setItem(storageKey(view), id); } catch { /* remembering is optional */ }
    window.history.pushState(null, '', `#/${view}/${id}`);
    transitionNavigation(() => setTabId(id));
  }

  function onTabKey(event) {
    const index = tabs.findIndex((tab) => tab.id === active.id);
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    const target = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs.at(-1)
      : step ? tabs[(index + step + tabs.length) % tabs.length] : null;
    if (!target) return;
    event.preventDefault();
    open(target.id);
    tabRefs.current.get(target.id)?.focus();
  }

  const { Component, action } = active;
  return (
    <section className={`admin-area staff-workspace${hasTabs ? '' : ' is-single'}`} aria-labelledby="staff-workspace-title">
      {/* Single pages already title themselves; the heading stays for screen readers. */}
      <div className={hasTabs ? 'admin-heading' : undefined}>
        <h1 id="staff-workspace-title" className={hasTabs ? undefined : 'visually-hidden'}>{workspace.title}</h1>
      </div>
      {hasTabs && (
        <div className="workspace-tabs no-print" role="tablist" aria-label={workspace.title} onKeyDown={onTabKey}>
          {tabs.map((tab) => (
            <button key={tab.id} type="button" role="tab" className="workspace-tab"
              id={`workspace-tab-${tab.id}`} aria-controls="workspace-tab-panel"
              aria-selected={tab.id === active.id} tabIndex={tab.id === active.id ? 0 : -1}
              ref={(element) => { if (element) tabRefs.current.set(tab.id, element); }}
              onClick={() => open(tab.id)}>
              {tab.label}
            </button>
          ))}
        </div>
      )}
      <div className="admin-section" key={active.id} id="workspace-tab-panel"
        role={hasTabs ? 'tabpanel' : undefined} aria-labelledby={hasTabs ? `workspace-tab-${active.id}` : undefined}>
        {action && (
          <div className="workspace-tab-actions">
            <Button variant="primary" type="button" onClick={() => onNavigate(action.path)}>
              <Plus size={16} aria-hidden="true" /> {action.label}
            </Button>
          </div>
        )}
        <Component embedded role={role} userRole={role} onSessionExpired={onSessionExpired}
          onNavigate={onNavigate} onBack={() => onNavigate('home')} />
      </div>
    </section>
  );
}
