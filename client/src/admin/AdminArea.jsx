import { useState } from 'react';
import CoursesPage from './CoursesPage.jsx';
import TermsPage from './TermsPage.jsx';
import './admin.css';

const SECTIONS = [
  { id: 'terms', label: 'Academic terms', Component: TermsPage },
  { id: 'courses', label: 'Course catalogue', Component: CoursesPage },
];

export default function AdminArea({ onExit, onSessionExpired }) {
  const [sectionId, setSectionId] = useState('terms');
  const { Component } = SECTIONS.find((section) => section.id === sectionId);

  return (
    <section className="admin-area" aria-labelledby="admin-title">
      <div className="admin-heading">
        <div>
          <p className="eyebrow">ADMINISTRATION</p>
          <h1 id="admin-title">Manage the system</h1>
        </div>
        <button className="text-button" type="button" onClick={onExit}>
          Back to overview
        </button>
      </div>

      <nav className="admin-tabs" aria-label="Administration sections">
        {SECTIONS.map((section) => (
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

      <Component onSessionExpired={onSessionExpired} />
    </section>
  );
}
