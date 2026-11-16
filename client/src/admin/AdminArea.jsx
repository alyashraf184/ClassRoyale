import useNavigationState from '../hooks/useNavigationState.js';
import { useState } from 'react';
import CoursesPage from './CoursesPage.jsx';
import TermsPage from './TermsPage.jsx';
import StudentsPage from './StudentsPage.jsx';
import './admin.css';
import CourseOfferingsPage from './CourseOfferingsPage.jsx';
import StandardSchedulesPage from './StandardSchedulesPage.jsx';
import AdvisorsPage from './AdvisorsPage.jsx';
import WorkflowDashboardPage from './WorkflowDashboardPage.jsx';
import MandatoryCourseRemovalRequestsPage from './MandatoryCourseRemovalRequestsPage.jsx';
import ExitExamRequestsPage from './ExitExamRequestsPage.jsx';
import GraduationPlansPage from './GraduationPlansPage.jsx';
import FinancialRecordsPage from './FinancialRecordsPage.jsx';
import ActivityHistorySearchPage from './ActivityHistorySearchPage.jsx';

export default function AdminArea({
  userRole,
  onExit,
  onSessionExpired,
}) {
  const sections =
    userRole === 'administrator'
      ? [
          {
            id: 'students',
            label: 'Student directory',
            Component: StudentsPage,
          },
          {
            id: 'terms',
            label: 'Academic terms',
            Component: TermsPage,
          },
          {
            id: 'courses',
            label: 'Course catalogue',
            Component: CoursesPage,
          },
          {
            id: 'course-offerings',
            label: 'Course offerings',
            Component: CourseOfferingsPage,
          },
          {
            id: 'extra-hours-financial-records',
            label: 'Extra-hours financial records',
            Component: FinancialRecordsPage,
          },
          {
            id: 'activity-history-search',
            label: 'Activity history search',
            Component: ActivityHistorySearchPage,
          },
        ]
      : [
          {
            id: 'workflow-dashboard',
            label: 'Pending-work dashboard',
            Component: WorkflowDashboardPage,
          },
          {
            id: 'mandatory-course-removal-requests',
            label: 'Removal requests',
            Component: MandatoryCourseRemovalRequestsPage,
          },
          {
            id: 'exit-exam-requests',
            label: 'Exit-exam requests',
            Component: ExitExamRequestsPage,
          },
          {
            id: 'graduation-plans',
            label: 'Graduation plans',
            Component: GraduationPlansPage,
          },
          {
            id: 'students',
            label: 'Student directory',
            Component: StudentsPage,
          },
          {
            id: 'advisors',
            label: 'Advisors',
            Component: AdvisorsPage,
          },
          {
            id: 'standard-schedules',
            label: 'Standard schedules',
            Component: StandardSchedulesPage,
          },
          {
            id: 'extra-hours-financial-records',
            label: 'Extra-hours financial records',
            Component: FinancialRecordsPage,
          },
          {
            id: 'activity-history-search',
            label: 'Activity history search',
            Component: ActivityHistorySearchPage,
          },
        ];

  const [sectionId, setSectionId] = useNavigationState('students');

  const activeSection =
    sections.find((section) => section.id === sectionId) ?? sections[0];

  const { Component } = activeSection;

  return (
    <section className="admin-area" aria-labelledby="admin-title">
      <div className="admin-heading">
        <div>
          <p className="eyebrow">ADMINISTRATION</p>
          <h1 id="admin-title">Manage the system</h1>
        </div>

        <button
          className="text-button"
          type="button"
          onClick={onExit}
        >
          Back to overview
        </button>
      </div>

      <nav className="admin-tabs" aria-label="Administration sections">
        {sections.map((section) => (
          <button
            key={section.id}
            type="button"
            className={section.id === sectionId ? 'is-active' : ''}
            aria-current={section.id === sectionId ? 'page' : undefined}
            onClick={() => setSectionId(section.id)}
          >
            {section.label}
          </button>
        ))}
      </nav>

      <div className="admin-section" key={activeSection.id}>
        <Component onSessionExpired={onSessionExpired} userRole={userRole} />
      </div>
    </section>
  );
}
