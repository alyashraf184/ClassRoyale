import { ArrowRight, Bell } from 'lucide-react';
import PlannerArtwork from './PlannerArtwork.jsx';
import { destinationIcon } from './WorkspaceNav.jsx';

const schedule = ['schedule', 'My schedule', 'View your timetable, rooms and course groups.'];
const deadlines = ['deadlines', 'Deadline Rescue Center', 'See your deadlines, blockers and next actions.'];
const priorityBox = ['advisor-priority', 'Advisor Priority Box', 'Find actionable cases by deadline urgency and time waiting.'];
const sandbox = ['semester-sandbox', 'Semester Sandbox', 'Try and compare temporary plans without changing your real schedule.'];
const destinations = {
  normal_student: [schedule, deadlines, sandbox, ['swap-requests', 'Swap requests', 'Browse groups and manage your swap requests.']],
  advising_student: [schedule, deadlines, sandbox, ['scheduling-preferences', 'Scheduling preferences', 'Rank your courses and preferred slots.'], ['academic-history', 'Academic history', 'Review courses, grades and transcripts.']],
  teaching_assistant: [['profile', 'My profile', 'View your teaching account and university contact details.']],
  advisor: [['advising-students', 'Student directory', 'Open an advising record or review a draft schedule.'], priorityBox, sandbox, ['my-graduation-plans', 'Graduation plans', 'Review the plans you advise.'], ['staff-slot-changes', 'Slot-change requests', 'Review requested timetable changes.']],
  coordinator: [['workflow-dashboard', 'Pending work', 'See every student’s workflow status and what is waiting on whom.'], priorityBox, sandbox, ['requests', 'Requests', 'Decide slot changes, removals, exit exams, graduation plans and extra hours.'], ['students', 'Student directory', 'Search for a student and open their record.']],
  administrator: [['students', 'Student directory', 'Search students and manage account status.'], ['courses', 'Course catalogue', 'Manage courses, prerequisites and CSV imports.'], ['course-offerings', 'Course offerings', 'Build, duplicate and publish offerings for a term.'], ['terms', 'Academic terms', 'Set term dates and the advising and swap deadlines.']],
};

export default function HomeOverview({ user, unreadCount, onNavigate, onNotifications, onProfile }) {
  const [primary, ...secondary] = destinations[user.role] || destinations.teaching_assistant;
  const PrimaryIcon = destinationIcon(primary[0]);
  const date = new Date();
  const greetingName = user.fullName?.trim()
    .replace(/^(?:(?:Dr|Prof|Professor|Mr|Mrs|Ms|Miss|Eng)\.?\s+)+/i, '')
    .split(/\s+/)[0] || 'there';
  return <section className="overview" aria-labelledby="overview-title">
    <header className="overview-heading">
      <h1 id="overview-title">Hello, {greetingName}.</h1>
      <time dateTime={date.toLocaleDateString('en-CA')}>{date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</time>
    </header>
    <button type="button" className="overview-feature" onClick={() => primary[0] === 'profile' ? onProfile() : onNavigate(primary[0])}>
      <span className="feature-copy">
        <span className="overview-icon" aria-hidden="true"><PrimaryIcon size={20} strokeWidth={1.8} /></span>
        <strong>{primary[1]}</strong><span>{primary[2]}</span><ArrowRight size={26} aria-hidden="true" />
      </span>
      <PlannerArtwork />
    </button>
    <div className="overview-links">
      {secondary.map(([id, name, description]) => {
        const Icon = destinationIcon(id);
        return <button key={id} type="button" className="overview-link"
          onClick={() => id === 'profile' ? onProfile() : onNavigate(id)}>
          <span className="overview-icon" aria-hidden="true"><Icon size={18} strokeWidth={1.8} /></span>
          <span className="overview-link-copy"><strong>{name}</strong><small>{description}</small></span><ArrowRight size={19} aria-hidden="true" />
        </button>;
      })}
      <button className="overview-link notification-link" type="button" onClick={onNotifications}>
        <span className="overview-icon" aria-hidden="true"><Bell size={18} strokeWidth={1.8} /></span>
        <span className="overview-link-copy"><strong>Notifications</strong><small>{unreadCount ? `${unreadCount} unread` : 'View your notification history.'}</small></span><ArrowRight size={19} aria-hidden="true" />
      </button>
    </div>
  </section>;
}
