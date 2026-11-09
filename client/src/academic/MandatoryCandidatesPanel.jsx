import { useEffect, useRef, useState } from 'react';
import '../advising/advising.css';
import './academic.css';
import LoadingState from '../components/LoadingState.jsx';

const REASON_LABELS = { failed: 'Failed', unattended: 'Unattended' };

function roleLabel(role) {
  return role ? role.split('_').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ') : '';
}

function lastAttempt(attempt) {
  const result = attempt.status === 'unattended' ? 'Absent' : attempt.grade ?? 'No grade';
  return `${attempt.termName || 'Term not recorded'} · ${result}`;
}

function Table({ label, columns, children }) {
  return (
    <div className="advising-directory-table-wrap" role="region" aria-label={label} tabIndex={0}>
      <table className="advising-directory-table">
        <caption className="advising-directory-caption">{label}</caption>
        <thead><tr>{columns.map((column) => <th scope="col" key={column}>{column}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

// Requirement 61: a READ-ONLY list of an advising student's failed and unattended courses
// for Advisors and Coordinators. It has no action buttons and never writes anything. A
// draft-schedule editor can embed it with <MandatoryCandidatesPanel studentId={...}
// onSessionExpired={...} />; leaving out onBack hides the back button.
export default function MandatoryCandidatesPanel({ studentId, onBack, onSessionExpired, backLabel = 'Back' }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const heading = useRef(null);

  useEffect(() => { if (onBack) heading.current?.focus(); }, [studentId]);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError('');
      try {
        const response = await fetch(`/api/mandatory-candidates/students/${encodeURIComponent(studentId)}`, { credentials: 'include', signal: controller.signal });
        if (response.status === 401) { onSessionExpired(); return; }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Unable to load mandatory-course candidates.');
        if (!controller.signal.aborted) setData(result);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [studentId, refresh]);

  const student = data?.student;
  const totals = data?.totals;
  return (
    <section className="advising-students-page academic-history-page" aria-labelledby="mandatory-candidates-title">
      <div className="advising-directory-heading">
        <div>
          <p className="eyebrow">MANDATORY-COURSE CANDIDATES</p>
          <h1 id="mandatory-candidates-title" tabIndex={-1} ref={heading}>{student?.fullName || 'Mandatory-course candidates'}</h1>
          {student && <p className="advising-directory-intro">{[student.studentId || 'Student ID not provided', student.major || 'Major not provided'].join(' · ')}</p>}
        </div>
        <div className="advising-directory-actions">
          <button className="text-button" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh</button>
          {onBack && <button className="text-button" type="button" onClick={onBack}>{backLabel}</button>}
        </div>
      </div>
      <p className="mandatory-rule">Failed and unattended courses are mandatory unless an approved removal applies.</p>
      {loading ? <LoadingState label="Loading mandatory-course candidates" /> : error ? <div role="alert" className="advising-directory-error">
        <p>{error}</p><button className="text-button" type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</button>
      </div> : data && <>
        <p className="mandatory-totals" role="status">{totals.mandatoryCount} mandatory {totals.mandatoryCount === 1 ? 'course' : 'courses'} · {totals.mandatoryCreditHours} credit hours</p>
        <section className="advising-detail-section" aria-labelledby="mandatory-courses-heading">
          <h2 id="mandatory-courses-heading">Mandatory courses</h2>
          {data.mandatory.length ? <Table label="Mandatory courses: failed or unattended, without an approved removal"
            columns={['Course code', 'Course name', 'Credit hours', 'Reason', 'Last attempt', 'Attempts', 'Prerequisites', 'Offering seasons']}>
            {data.mandatory.map((course) => <tr key={course.courseCode}>
              <th scope="row">{course.courseCode}</th>
              <td>{course.courseName}{!course.inCatalogue && <span className="academic-prerequisite">No longer in the catalogue</span>}</td>
              <td>{course.creditHours}</td>
              <td>
                <span className="mandatory-badges">
                  {course.reasons.map((reason) => <span key={reason} className="status-badge is-failed">{REASON_LABELS[reason] || reason}</span>)}
                  {course.currentlyEnrolled && <span className="status-badge is-passed">In progress</span>}
                </span>
              </td>
              <td>{lastAttempt(course.lastAttempt)}</td>
              <td>{course.attemptsCount}</td>
              <td>{course.prerequisites.length ? course.prerequisites.map((prerequisite) => <span key={prerequisite.code}
                className={`academic-prerequisite ${prerequisite.passed ? 'is-passed' : ''}`}>{prerequisite.code} ({prerequisite.passed ? 'met' : 'not met'})</span>) : 'None'}</td>
              <td>{course.offeringSeasons.length ? course.offeringSeasons.join(', ') : 'Not recorded'}</td>
            </tr>)}
          </Table> : <p>{data.removalApproved.length ? 'No mandatory courses remain: every failed or unattended course has an approved removal.' : 'No failed or unattended courses — no mandatory-course candidates.'}</p>}
        </section>
        <section className="advising-detail-section" aria-labelledby="mandatory-removed-heading">
          <h2 id="mandatory-removed-heading">Removal approved (not mandatory)</h2>
          {data.removalApproved.length ? <Table label="Failed or unattended courses with an approved removal"
            columns={['Course code', 'Course name', 'Approved on', 'Approved by', 'Reason']}>
            {data.removalApproved.map((course) => <tr key={course.courseCode}>
              <th scope="row">{course.courseCode}</th>
              <td>{course.courseName}</td>
              <td>{course.removal.approvedAt ? new Date(course.removal.approvedAt).toLocaleDateString() : 'Not recorded'}</td>
              <td>{course.removal.approvedBy.fullName || 'Not recorded'}{course.removal.approvedBy.role ? ` (${roleLabel(course.removal.approvedBy.role)})` : ''}</td>
              <td className="mandatory-reason">{course.removal.reason || 'No reason recorded'}</td>
            </tr>)}
          </Table> : <p>No approved removals.</p>}
        </section>
      </>}
    </section>
  );
}
