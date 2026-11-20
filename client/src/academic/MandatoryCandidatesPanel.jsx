import Dropdown from '../components/Dropdown.jsx';
import Button from '../components/Button.jsx';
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

// Requirement 61: read-only candidate data for Advisors and Coordinators. Requirement 64
// adds Advisor-only removal-request controls when canRequestRemoval is explicitly enabled.
// A draft-schedule editor can embed this panel without those controls.
export default function MandatoryCandidatesPanel({
  studentId, onBack, onSessionExpired, backLabel = 'Back', canRequestRemoval = false,
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [requestOptions, setRequestOptions] = useState(null);
  const [requestOptionsError, setRequestOptionsError] = useState('');
  const [requestCourseId, setRequestCourseId] = useState('');
  const [requestReasonType, setRequestReasonType] = useState('');
  const [requestReason, setRequestReason] = useState('');
  const [requestError, setRequestError] = useState('');
  const [requestMessage, setRequestMessage] = useState('');
  const [requestSaving, setRequestSaving] = useState(false);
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
  }, [studentId, refresh, onSessionExpired]);

  useEffect(() => {
    if (!canRequestRemoval) return undefined;
    const controller = new AbortController();
    async function loadRequestOptions() {
      setRequestOptions(null);
      setRequestOptionsError('');
      try {
        const response = await fetch(`/api/mandatory-course-removal-requests/students/${encodeURIComponent(studentId)}/options`, {
          credentials: 'include',
          signal: controller.signal,
        });
        if (response.status === 401) { onSessionExpired(); return; }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Unable to load removal-request options.');
        if (!controller.signal.aborted) setRequestOptions(result);
      } catch (failure) {
        if (!controller.signal.aborted) setRequestOptionsError(failure.message);
      }
    }
    loadRequestOptions();
    return () => controller.abort();
  }, [canRequestRemoval, studentId, refresh, onSessionExpired]);

  async function submitRemovalRequest(event, courseCode) {
    event.preventDefault();
    setRequestSaving(true);
    setRequestError('');
    setRequestMessage('');
    try {
      const response = await fetch(`/api/mandatory-course-removal-requests/students/${encodeURIComponent(studentId)}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          courseId: requestCourseId,
          reasonType: requestReasonType,
          reason: requestReason,
        }),
      });
      if (response.status === 401) { onSessionExpired(); return; }
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to submit removal request.');
      setRequestMessage(`Removal request for ${courseCode} submitted for Coordinator review.`);
      setRequestCourseId('');
      setRequestReasonType('');
      setRequestReason('');
      setRefresh((value) => value + 1);
    } catch (failure) {
      setRequestError(failure.message);
    } finally {
      setRequestSaving(false);
    }
  }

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
          <Button variant="quiet" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh</Button>
          {onBack && <Button variant="quiet" type="button" onClick={onBack}>{backLabel}</Button>}
        </div>
      </div>
      <p className="mandatory-rule">Failed and unattended courses are mandatory unless an approved removal applies.</p>
      {loading ? <LoadingState label="Loading mandatory-course candidates" /> : error ? <div role="alert" className="advising-directory-error">
        <p>{error}</p><Button type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</Button>
      </div> : data && <>
        {requestOptionsError && <p className="advising-directory-error" role="alert">{requestOptionsError}</p>}
        {requestError && <p className="advising-directory-error" role="alert">{requestError}</p>}
        {requestMessage && <p role="status">{requestMessage}</p>}
        <p className="mandatory-totals" role="status">{totals.mandatoryCount} mandatory {totals.mandatoryCount === 1 ? 'course' : 'courses'} · {totals.mandatoryCreditHours} credit hours</p>
        <section className="advising-detail-section" aria-labelledby="mandatory-courses-heading">
          <h2 id="mandatory-courses-heading">Mandatory courses</h2>
          {data.mandatory.length ? <Table label="Mandatory courses: failed or unattended, without an approved removal"
            columns={['Course code', 'Course name', 'Credit hours', 'Reason', 'Last attempt', 'Attempts', 'Prerequisites', 'Offering seasons', ...(canRequestRemoval ? ['Removal request'] : [])]}>
            {data.mandatory.map((course) => {
              const requestCourse = requestOptions?.courses.find((item) => item.courseCode === course.courseCode);
              const availableReasons = requestCourse?.reasons.filter((item) => item.available) ?? [];
              return <tr key={course.courseCode}>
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
              {canRequestRemoval && <td>
                {!requestOptions && !requestOptionsError ? 'Loading reasons…' : !requestCourse?.courseId ? 'Unavailable' : requestCourseId !== requestCourse.courseId
                  ? requestCourse.pendingRequest ? 'Pending Coordinator review' : availableReasons.length === 0
                    ? <details><summary>No eligible reason</summary><ul>{requestCourse.reasons.map((item) => (
                      <li key={item.type}>{item.label}: {item.unavailableReason}</li>
                    ))}</ul></details>
                    : <Button variant="quiet" type="button" onClick={() => {
                    setRequestError('');
                    setRequestCourseId(requestCourse.courseId);
                    setRequestReasonType(availableReasons[0]?.type ?? '');
                    setRequestReason('');
                  }}>Request removal</Button>
                  : <form onSubmit={(event) => submitRemovalRequest(event, course.courseCode)}>
                    <label>Reason category
                      <Dropdown value={requestReasonType} onChange={(event) => setRequestReasonType(event.target.value)} required>
                        <option value="">Select an eligible reason</option>
                        {requestCourse.reasons.map((item) => <option key={item.type} value={item.type} disabled={!item.available}>
                          {item.label}{item.available ? '' : ` — ${item.unavailableReason}`}
                        </option>)}
                      </Dropdown>
                    </label>
                    <label>Reason details
                      <textarea value={requestReason} onChange={(event) => setRequestReason(event.target.value)} minLength={5} maxLength={500} required />
                    </label>
                    <Button variant="primary" type="submit" disabled={requestSaving || !requestReasonType || requestReason.trim().length < 5}>
                      {requestSaving ? 'Submitting…' : 'Submit request'}
                    </Button>
                    <Button variant="quiet" type="button" disabled={requestSaving} onClick={() => setRequestCourseId('')}>Cancel</Button>
                  </form>}
              </td>}
            </tr>;
            })}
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
