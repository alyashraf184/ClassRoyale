import Button from '../components/Button.jsx';
import useNavigationState from '../hooks/useNavigationState.js';
import { useEffect, useRef, useState } from 'react';
import TranscriptView from './TranscriptView.jsx';
import LoadingState from '../components/LoadingState.jsx';
import MajorBadge from '../components/MajorBadge.jsx';
import WorkspaceTabs from '../components/WorkspaceTabs.jsx';
import '../advising/advising.css';
import './academic.css';

const MAKEUP_LABELS = { first_makeup: '1st makeup', second_makeup: '2nd makeup' };

const courseTabs = [
  { id: 'completed', label: 'Completed courses' },
  { id: 'current', label: 'Current courses' },
  { id: 'remaining', label: 'Remaining courses' },
];

function CourseTable({ label, caption, columns, rows }) {
  return (
    <div className="advising-directory-table-wrap" role="region" aria-label={label} tabIndex={0}>
      <table className="advising-directory-table">
        <caption className="advising-directory-caption">{caption}</caption>
        <thead><tr>{columns.map((column) => <th scope="col" key={column}>{column}</th>)}</tr></thead>
        <tbody>{rows}</tbody>
      </table>
    </div>
  );
}

export default function AcademicHistoryView({ endpoint, onBack, backLabel, onSessionExpired, activeTab, onTabChange }) {
  const [history, setHistory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const heading = useRef(null);
  const [showTranscripts, setShowTranscripts] = useNavigationState(false);
  const [localTab, setLocalTab] = useState('completed');
  const tab = courseTabs.find(({ id }) => id === (activeTab ?? localTab)) ?? courseTabs[0];

  useEffect(() => { heading.current?.focus(); }, [endpoint]);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError('');
      try {
        const response = await fetch(endpoint, { credentials: 'include', signal: controller.signal });
        if (response.status === 401) { onSessionExpired(); return; }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Unable to load academic history.');
        if (!controller.signal.aborted) setHistory(result.academicHistory);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [endpoint, refresh]);

  // Requirement 55: transcripts live under the same endpoint, so every role's entry point is this page.
  if (showTranscripts) return <TranscriptView baseEndpoint={`${endpoint}/transcripts`} onBack={() => setShowTranscripts(false)} onSessionExpired={onSessionExpired} />;

  const student = history?.student;
  const advisor = student?.assignedAdvisor;
  return (
    <section className="advising-students-page academic-history-page" aria-labelledby="academic-history-title">
      <div className="advising-directory-heading">
        <div>
          <p className="eyebrow">ACADEMIC HISTORY</p>
          <h1 id="academic-history-title" tabIndex={-1} ref={heading}>{student?.fullName || 'Academic history'}</h1>
          {student && <p className="advising-directory-intro">{[student.studentId, student.email].filter(Boolean).join(' · ')}</p>}
        </div>
        <div className="advising-directory-actions">
          <Button variant="quiet" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh</Button>
          <Button type="button" onClick={() => setShowTranscripts(true)}>View transcripts</Button>
          <Button variant="quiet" type="button" onClick={onBack}>{backLabel}</Button>
        </div>
      </div>
      {loading ? <LoadingState label="Loading academic history" /> : error ? <div role="alert" className="advising-directory-error">
        <p>{error}</p><Button type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</Button>
      </div> : history && <>
        <dl className="academic-summary">
          <div>
            <dt>Advisor</dt>
            <dd>{advisor ? <>{advisor.fullName}<br /><a className="profile-advisor-email" href={`mailto:${advisor.email}`}>{advisor.email}</a></> : 'No advisor assigned yet'}</dd>
          </div>
          <div><dt>Major</dt><dd><MajorBadge major={student.major} /></dd></div>
          <div><dt>GPA</dt><dd>{history.summary.gpa == null ? 'Not available' : history.summary.gpa.toFixed(2)}</dd></div>
          <div><dt>Completed hours</dt><dd>{history.summary.completedHours}</dd></div>
          <div><dt>Current semester</dt><dd>{student.currentSemester || 'Not provided'}</dd></div>
        </dl>
        <WorkspaceTabs tabs={courseTabs} activeId={tab.id} onChange={onTabChange ?? setLocalTab}
          label="Academic history courses" idPrefix="academic-history" />
        <section id="academic-history-tab-panel" role="tabpanel" aria-labelledby={`academic-history-tab-${tab.id}`} tabIndex={0}>
          {tab.id === 'completed' && (history.completed.length ? <CourseTable label="Completed courses" caption="Completed courses with grades, newest term first"
            columns={['Course code', 'Course name', 'Credit hours', 'Term', 'Grade', 'Result']}
            rows={history.completed.map((course, index) => <tr key={`${course.courseCode}-${index}`}>
              <th scope="row">{course.courseCode}</th><td>{course.courseName}</td><td>{course.creditHours}</td>
              <td>{course.transferCredit ? 'Transfer credit' : [course.termName || 'Not recorded', MAKEUP_LABELS[course.examPeriod]].filter(Boolean).join(' · ')}</td>
              {/* Transfer credits count toward hours but not the GPA, so their grade is not shown. */}
              <td>{course.transferCredit ? '—' : course.grade}</td>
              <td>{course.transferCredit
                ? <span className="status-badge is-published">Credited</span>
                : <span className={`status-badge ${course.passed ? 'is-passed' : 'is-failed'}`}>{course.passed ? 'Passed' : 'Failed'}</span>}</td>
            </tr>)} /> : <p>No completed courses are recorded yet.</p>)}
          {tab.id === 'current' && (history.current.length ? <CourseTable label="Current courses" caption="Courses being taken now"
            columns={['Course code', 'Course name', 'Credit hours', 'Term']}
            rows={history.current.map((course, index) => <tr key={`${course.courseCode}-${index}`}>
              <th scope="row">{course.courseCode}</th><td>{course.courseName}</td><td>{course.creditHours}</td>
              <td>{course.termName || 'Not recorded'}</td>
            </tr>)} /> : <p>No current courses are recorded.</p>)}
          {tab.id === 'remaining' && (!history.programMajor ? <p>Remaining courses cannot be determined until a recognised major is recorded for this student.</p>
            : history.remaining.length ? <CourseTable label="Remaining courses" caption="Remaining courses with credit hours, prerequisites and offering seasons"
              columns={['Course code', 'Course name', 'Credit hours', 'Prerequisites', 'Offering seasons', 'Recommended semester']}
              rows={history.remaining.map((course) => <tr key={course.code}>
                <th scope="row">{course.code}</th><td>{course.name}</td><td>{course.creditHours}</td>
                <td>{course.prerequisites.length ? course.prerequisites.map((prerequisite) => <span key={prerequisite.code}
                  className={`academic-prerequisite ${prerequisite.passed ? 'is-passed' : ''}`}>{prerequisite.code} ({prerequisite.passed ? 'passed' : 'not passed'})</span>) : 'None'}</td>
                <td>{course.offeringSeasons.length ? course.offeringSeasons.join(', ') : 'Not recorded'}</td>
                <td>{course.recommendedSemester ?? 'Not recorded'}</td>
              </tr>)} /> : <p>No remaining courses: every course in the {history.programMajor} catalogue is passed or in progress.</p>)}
        </section>
      </>}
    </section>
  );
}
