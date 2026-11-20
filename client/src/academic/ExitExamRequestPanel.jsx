import Dropdown from '../components/Dropdown.jsx';
import Button from '../components/Button.jsx';
import { useEffect, useRef, useState } from 'react';
import '../advising/advising.css';
import './academic.css';
import LoadingState from '../components/LoadingState.jsx';

const REASON_OPTIONS = [
  { value: 'not_offered', label: 'The course is not offered in any upcoming term' },
  { value: 'no_valid_placement', label: 'No valid placement remains before graduation' },
  { value: 'other', label: 'Other reason' },
];

const STATUS_LABELS = { pending: 'Pending Coordinator review', approved: 'Approved', rejected: 'Rejected', withdrawn: 'Withdrawn' };

function decisionByline(decision) {
  const parts = [decision.decidedByName, decision.decidedAt && new Date(decision.decidedAt).toLocaleString()].filter(Boolean);
  return parts.length ? ` (${parts.join(', ')})` : '';
}

// Requirement 108: an Advisor requests that a student's single remaining failed course be
// represented by an exit exam, because it cannot be placed in the next Winter, Spring or
// Summer term. Requirements 109 and 115 (Coordinator decision, student view) are separate.
export default function ExitExamRequestPanel({ studentId, onBack, onSessionExpired, backLabel = 'Back' }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [reasonType, setReasonType] = useState('');
  const [explanation, setExplanation] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [submitMessage, setSubmitMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const heading = useRef(null);

  useEffect(() => { if (onBack) heading.current?.focus(); }, [studentId]);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError('');
      try {
        const response = await fetch(`/api/exit-exam-requests/students/${encodeURIComponent(studentId)}/options`, {
          credentials: 'include',
          signal: controller.signal,
        });
        if (response.status === 401) { onSessionExpired(); return; }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Unable to load exit-exam options.');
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

  async function submitRequest(event) {
    event.preventDefault();
    setSaving(true);
    setSubmitError('');
    setSubmitMessage('');
    try {
      const response = await fetch(`/api/exit-exam-requests/students/${encodeURIComponent(studentId)}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reasonType, explanation }),
      });
      if (response.status === 401) { onSessionExpired(); return; }
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to submit the exit-exam request.');
      setSubmitMessage(`Exit-exam request for ${result.request.courseCode} submitted for Coordinator review.`);
      setReasonType('');
      setExplanation('');
      setRefresh((value) => value + 1);
    } catch (failure) {
      setSubmitError(failure.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="advising-students-page academic-history-page" aria-labelledby="exit-exam-title">
      <div className="advising-directory-heading">
        <div>
          <p className="eyebrow">EXIT-EXAM REQUEST</p>
          <h1 id="exit-exam-title" tabIndex={-1} ref={heading}>{data?.student?.fullName || 'Exit-exam request'}</h1>
          {data?.student && <p className="advising-directory-intro">{data.student.studentId || 'Student ID not provided'}</p>}
        </div>
        <div className="advising-directory-actions">
          <Button variant="quiet" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh</Button>
          {onBack && <Button variant="quiet" type="button" onClick={onBack}>{backLabel}</Button>}
        </div>
      </div>
      <p className="mandatory-rule">
        An exit exam may represent a student's single remaining failed course when it cannot be placed in the next
        Winter, Spring or Summer term.
      </p>
      {loading ? <LoadingState label="Loading exit-exam options" /> : error ? <div role="alert" className="advising-directory-error">
        <p>{error}</p><Button type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</Button>
      </div> : data && <>
        {submitError && <p className="advising-directory-error" role="alert">{submitError}</p>}
        {submitMessage && <p role="status">{submitMessage}</p>}
        {data.course && (
          <section className="advising-detail-section" aria-labelledby="exit-exam-course-heading">
            <h2 id="exit-exam-course-heading">Remaining failed course</h2>
            <dl className="profile-grid">
              <div><dt>Course code</dt><dd>{data.course.code}</dd></div>
              <div><dt>Course name</dt><dd>{data.course.name}</dd></div>
              <div><dt>Credit hours</dt><dd>{data.course.creditHours}</dd></div>
            </dl>
          </section>
        )}
        {data.lastDecision && (
          <section className="exit-exam-rejection-notice" aria-labelledby="exit-exam-rejection-heading">
            <h2 id="exit-exam-rejection-heading">Previous request rejected</h2>
            <p>The Coordinator rejected the exit-exam request for {data.lastDecision.courseCode}{decisionByline(data.lastDecision)}.</p>
            <p><strong>Coordinator response:</strong> {data.lastDecision.responseNote}</p>
            <p>Place this course in a valid Winter, Spring or Summer term before submitting the graduation plan, or submit a new exit-exam request below.</p>
          </section>
        )}
        {data.eligible ? (
          <form className="exit-exam-form" onSubmit={submitRequest}>
            <label>Reason category
              <Dropdown value={reasonType} onChange={(event) => setReasonType(event.target.value)} required>
                <option value="">Select a reason</option>
                {REASON_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </Dropdown>
            </label>
            <label>Explanation
              <textarea
                className="exit-exam-explanation"
                value={explanation}
                onChange={(event) => setExplanation(event.target.value)}
                minLength={5}
                maxLength={500}
                rows={5}
                placeholder="Explain why this course cannot be placed in the next Winter, Spring or Summer term."
                required
              />
            </label>
            <Button variant="primary" type="submit" disabled={saving || !reasonType || explanation.trim().length < 5}>
              {saving ? 'Submitting…' : 'Submit exit-exam request'}
            </Button>
            {!saving && (!reasonType || explanation.trim().length < 5) && (
              <p className="exit-exam-form-hint">
                {!reasonType
                  ? 'Select a reason category to enable submission.'
                  : `Write at least 5 characters (${explanation.trim().length}/5).`}
              </p>
            )}
          </form>
        ) : (
          <p>
            {data.activeRequest
              ? `An exit-exam request for ${data.activeRequest.courseCode} is ${STATUS_LABELS[data.activeRequest.status] || data.activeRequest.status}.`
              : data.ineligibleReason}
          </p>
        )}
      </>}
    </section>
  );
}
