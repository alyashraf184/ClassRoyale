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

function CourseCard({ course, children }) {
  return (
    <li className="mandatory-course-card">
      <h3><span className="mandatory-course-code">{course.courseCode}</span>{course.courseName}</h3>
      {children}
    </li>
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
          ...(requestReasonType === 'other' && { reason: requestReason.trim() }),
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
          {data.mandatory.length ? <ul className="mandatory-course-list" aria-labelledby="mandatory-courses-heading">
            {data.mandatory.map((course) => {
              const requestCourse = requestOptions?.courses.find((item) => item.courseCode === course.courseCode);
              return <CourseCard key={course.courseCode} course={course}>
                {!course.inCatalogue && <span className="academic-prerequisite">No longer in the catalogue</span>}
                <div className="mandatory-badges">
                  {course.reasons.map((reason) => <span key={reason} className="status-badge is-failed">{REASON_LABELS[reason] || reason}</span>)}
                  {course.currentlyEnrolled && <span className="status-badge is-passed">In progress</span>}
                </div>
                <dl className="mandatory-course-facts">
                  <div><dt>Credit hours</dt><dd>{course.creditHours}</dd></div>
                  <div><dt>Offering seasons</dt><dd>{course.offeringSeasons.length ? course.offeringSeasons.join(', ') : 'Not recorded'}</dd></div>
                  <div><dt>Last attempt</dt><dd>{lastAttempt(course.lastAttempt)}</dd></div>
                  <div><dt>Attempts</dt><dd>{course.attemptsCount}</dd></div>
                  <div><dt>Prerequisites</dt><dd>{course.prerequisites.length ? course.prerequisites.map((prerequisite) => <span key={prerequisite.code}
                    className={`academic-prerequisite ${prerequisite.passed ? 'is-passed' : ''}`}>{prerequisite.code} ({prerequisite.passed ? 'met' : 'not met'})</span>) : 'None'}</dd></div>
                </dl>
              {canRequestRemoval && <div className="mandatory-removal-actions" aria-label="Removal request" role="group">
                {!requestOptions && !requestOptionsError ? 'Loading reasons…' : !requestCourse?.courseId ? 'Unavailable' : requestCourseId !== requestCourse.courseId
                  ? requestCourse.pendingRequest ? 'Pending Coordinator review'
                    : <Button variant="quiet" type="button" onClick={() => {
                    setRequestError('');
                    setRequestCourseId(requestCourse.courseId);
                    setRequestReasonType('');
                    setRequestReason('');
                  }}>Request removal</Button>
                  : <form onSubmit={(event) => submitRemovalRequest(event, course.courseCode)}>
                    <label>Reason category
                      <Dropdown value={requestReasonType} onChange={(event) => setRequestReasonType(event.target.value)} required>
                        <option value="" hidden>Select a reason</option>
                        {requestCourse.reasons.filter((item) => item.available).map((item) => <option key={item.type} value={item.type}>
                          {item.label}
                        </option>)}
                        {requestCourse.reasons.filter((item) => !item.available).map((item) => <option key={item.type} value={item.type} disabled>
                          {item.label} — {item.unavailableReason}
                        </option>)}
                      </Dropdown>
                    </label>
                    {requestReasonType === 'other' && <label>Custom reason (5–500 characters)
                      <textarea value={requestReason} onChange={(event) => setRequestReason(event.target.value)} minLength={5} maxLength={500} required />
                    </label>}
                    <div className="mandatory-removal-buttons"><Button variant="primary" type="submit" disabled={requestSaving || !requestReasonType || (requestReasonType === 'other' && requestReason.trim().length < 5)}>
                      {requestSaving ? 'Submitting…' : 'Submit request'}
                    </Button>
                    <Button variant="quiet" type="button" disabled={requestSaving} onClick={() => setRequestCourseId('')}>Cancel</Button></div>
                  </form>}
              </div>}
            </CourseCard>;
            })}
          </ul> : <p>{data.removalApproved.length ? 'No mandatory courses remain: every failed or unattended course has an approved removal.' : 'No failed or unattended courses — no mandatory-course candidates.'}</p>}
        </section>
        <section className="advising-detail-section" aria-labelledby="mandatory-removed-heading">
          <h2 id="mandatory-removed-heading">Removal approved (not mandatory)</h2>
          {data.removalApproved.length ? <ul className="mandatory-course-list" aria-labelledby="mandatory-removed-heading">
            {data.removalApproved.map((course) => <CourseCard key={course.courseCode} course={course}>
              <dl className="mandatory-course-facts">
                <div><dt>Approved on</dt><dd>{course.removal.approvedAt ? new Date(course.removal.approvedAt).toLocaleDateString() : 'Not recorded'}</dd></div>
                <div><dt>Approved by</dt><dd>{course.removal.approvedBy.fullName || 'Not recorded'}{course.removal.approvedBy.role ? ` (${roleLabel(course.removal.approvedBy.role)})` : ''}</dd></div>
                <div className="mandatory-removal-reason"><dt>Reason</dt><dd>{course.removal.reason || 'No reason recorded'}</dd></div>
              </dl>
            </CourseCard>)}
          </ul> : <p>No approved removals.</p>}
        </section>
      </>}
    </section>
  );
}
