import Dropdown from '../components/Dropdown.jsx';
import { withReason } from '../utils/apiErrors.js';
import ConfirmDialog, { useConfirm } from '../components/ConfirmDialog.jsx';
import { Send, Trash2 } from 'lucide-react';
import Button from '../components/Button.jsx';
import { useEffect, useRef, useState } from 'react';
import '../advising/advising.css';
import './academic.css';
import LoadingState from '../components/LoadingState.jsx';

const SLOT_LABELS = { winter: 'Winter', spring: 'Spring', summer: 'Summer' };
const SLOTS = ['winter', 'spring', 'summer'];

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

// Requirements 103-105: an Advisor creates, edits and deletes a private draft graduation
// plan, assigning every remaining course to the next Winter, Spring or Summer term.
// Requirements 106-107 (save as a private draft, submit) and the Coordinator/student sides
// (110-115) build on this same data and come later.
export default function GraduationPlanPanel({ studentId, onBack, onSessionExpired, backLabel = 'Back' }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [slotByCode, setSlotByCode] = useState({});
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitIssues, setSubmitIssues] = useState([]);
  const heading = useRef(null);

  useEffect(() => { if (onBack) heading.current?.focus(); }, [studentId]);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError('');
      try {
        const response = await fetch(`/api/graduation-plans/students/${encodeURIComponent(studentId)}`, {
          credentials: 'include', signal: controller.signal,
        });
        if (response.status === 401) { onSessionExpired(); return; }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Unable to load the graduation plan.');
        if (controller.signal.aborted) return;
        setData(result);
        const nextSlotByCode = {};
        const stale = new Set((result.staleAssignments ?? []).map((item) => item.courseCode));
        for (const course of result.plan?.assignments ?? []) {
          if (!stale.has(course.courseCode)) nextSlotByCode[course.courseCode] = course.termSlot;
        }
        setSlotByCode(nextSlotByCode);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [studentId, refresh, onSessionExpired]);

  function setSlot(code, value) {
    setSlotByCode((current) => {
      const next = { ...current };
      if (value) next[code] = value;
      else delete next[code];
      return next;
    });
  }

  async function saveDraft(event) {
    event.preventDefault();
    setSaving(true);
    setFormError('');
    setNotice('');
    try {
      const assignments = Object.entries(slotByCode).map(([courseCode, termSlot]) => ({ courseCode, termSlot }));
      const hasDraft = Boolean(data.plan);
      const url = hasDraft
        ? `/api/graduation-plans/${encodeURIComponent(data.plan.id)}`
        : `/api/graduation-plans/students/${encodeURIComponent(studentId)}`;
      const response = await fetch(url, {
        method: hasDraft ? 'PUT' : 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignments }),
      });
      if (response.status === 401) { onSessionExpired(); return; }
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to save the graduation plan.');
      setNotice(hasDraft ? 'Draft saved.' : 'Draft created.');
      setRefresh((value) => value + 1);
    } catch (failure) {
      setFormError(failure.message);
    } finally {
      setSaving(false);
    }
  }

  async function deleteDraft() {
    setDeleting(true);
    setFormError('');
    try {
      const response = await fetch(`/api/graduation-plans/${encodeURIComponent(data.plan.id)}`, {
        method: 'DELETE', credentials: 'include',
      });
      if (response.status === 401) { onSessionExpired(); return; }
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to delete the draft.');
      setIsConfirmingDelete(false);
      setNotice('Draft deleted.');
      setRefresh((value) => value + 1);
    } catch (failure) {
      setFormError(failure.message);
      setIsConfirmingDelete(false);
    } finally {
      setDeleting(false);
    }
  }

  const [confirmDialog, askConfirm] = useConfirm();
  // The assignments as last saved, to spot and discard unsaved changes.
  const staleCodes = new Set((data?.staleAssignments ?? []).map((item) => item.courseCode));
  const savedSlotByCode = Object.fromEntries((data?.plan?.assignments ?? [])
    .filter((course) => !staleCodes.has(course.courseCode)).map((course) => [course.courseCode, course.termSlot]));
  const sortedEntries = (value) => JSON.stringify(Object.entries(value).filter(([, slot]) => slot).sort());
  const hasUnsavedAssignments = sortedEntries(slotByCode) !== sortedEntries(savedSlotByCode);

  async function submitPlan() {
    setSubmitting(true);
    setSubmitError('');
    setSubmitIssues([]);
    setNotice('');
    try {
      const response = await fetch(`/api/graduation-plans/${encodeURIComponent(data.plan.id)}/submit`, {
        method: 'POST', credentials: 'include',
      });
      if (response.status === 401) { onSessionExpired(); return; }
      const result = await response.json();
      if (!response.ok) {
        setSubmitError(result.error || 'Unable to submit the graduation plan.');
        setSubmitIssues([
          ...(result.issues ?? []),
          ...(result.unassigned ?? []).map((course) => `${course.code} is not assigned to a term.`),
        ]);
        return;
      }
      setNotice('Plan submitted. It is read-only while awaiting the Coordinator’s decision.');
      setRefresh((value) => value + 1);
    } catch (failure) {
      setSubmitError(withReason('The graduation plan could not be submitted', failure));
    } finally {
      setSubmitting(false);
    }
  }

  const isDraftOrNew = !data?.plan || data.plan.status === 'draft';

  return (
    <section className="advising-students-page academic-history-page" aria-labelledby="graduation-plan-title">
      <div className="advising-directory-heading">
        <div>
          <p className="eyebrow">GRADUATION PLAN</p>
          <h1 id="graduation-plan-title" tabIndex={-1} ref={heading}>{data?.student?.fullName || 'Graduation plan'}</h1>
          {data?.student && <p className="advising-directory-intro">{data.student.studentId || 'Student ID not provided'}</p>}
        </div>
        <div className="advising-directory-actions">
          <Button variant="quiet" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh</Button>
          {onBack && <Button variant="quiet" type="button" onClick={onBack}>{backLabel}</Button>}
        </div>
      </div>
      <p className="mandatory-rule">
        Assign every remaining course to the next Winter, Spring or Summer term. Course offering seasons, prerequisite
        order and the per-term credit-hour limit are checked below; a draft can be saved even while some issues remain.
      </p>
      {loading ? <LoadingState label="Loading graduation plan" /> : error ? <div role="alert" className="advising-directory-error">
        <p>{error}</p><Button type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</Button>
      </div> : data && <>
        {notice && <p role="status">{notice}</p>}
        {formError && <p className="advising-directory-error" role="alert">{formError}</p>}

        {data.plan && data.plan.status !== 'draft' && (
          <p className="exit-exam-form-hint">
            This plan is {data.plan.status} and can no longer be edited here.
            {data.plan.lastDecision && ` Coordinator response: ${data.plan.lastDecision.responseNote}`}
          </p>
        )}
        {/* Requirement 113: a rejected plan returns here as a draft, with the Coordinator's note. */}
        {data.plan?.returnedForChanges && (
          <div className="graduation-plan-returned" role="status">
            <strong>Returned by the Coordinator for changes</strong>
            <p>{data.plan.lastDecision.decidedByName}{data.plan.lastDecision.decidedAt && `, ${new Date(data.plan.lastDecision.decidedAt).toLocaleString()}`}: {data.plan.lastDecision.responseNote}</p>
            <p>Correct the plan below and submit it again.</p>
          </div>
        )}
        {data.staleAssignments?.length > 0 && (
          <div className="graduation-plan-returned" role="status">
            <strong>Some saved assignments no longer apply</strong>
            <ul>{data.staleAssignments.map((item) => <li key={item.courseCode}>{item.courseCode} ({SLOT_LABELS[item.termSlot] ?? item.termSlot}) is {item.reason}.</li>)}</ul>
            {data.plan?.status === 'draft' && <p>Save the plan to remove them.</p>}
          </div>
        )}

        <section className="advising-detail-section" aria-labelledby="graduation-plan-limit-heading">
          <h2 id="graduation-plan-limit-heading">Per-term credit-hour limit</h2>
          <p>
            {data.creditHourLimit} hours per term
            {data.creditHourLimitIsFallback && ' (the standard allowance could not be determined for this student, so a default limit is used)'}.
          </p>
          <Table label="Credit hours assigned per term" columns={['Term', 'Assigned hours', 'Limit']}>
            {SLOTS.map((slot) => (
              <tr key={slot}>
                <th scope="row">{SLOT_LABELS[slot]}</th>
                <td>{data.perSlot[slot].creditHours}</td>
                <td>{data.perSlot[slot].limit}</td>
              </tr>
            ))}
          </Table>
        </section>

        {data.issues.length > 0 && (
          <section className="advising-detail-section" aria-labelledby="graduation-plan-issues-heading">
            <h2 id="graduation-plan-issues-heading">Validation issues</h2>
            <ul>{data.issues.map((issue, index) => <li key={index} className="academic-prerequisite">{issue}</li>)}</ul>
          </section>
        )}

        <p role="status">
          {data.canSubmit
            ? 'Every remaining course is assigned without issues; this plan is ready to submit.'
            : `Not yet ready to submit: ${data.unassigned.length} course(s) unassigned${data.issues.length ? `, ${data.issues.length} issue(s)` : ''}.`}
        </p>
        {submitError && (
          <div role="alert" className="advising-directory-error">
            <p>{submitError}</p>
            {submitIssues.length > 0 && <ul>{submitIssues.map((issue, index) => <li key={index}>{issue}</li>)}</ul>}
          </div>
        )}

        {data.exitExamCourseCode && (
          <p className="exit-exam-form-hint">{data.exitExamCourseCode} is covered by an approved exit exam and does not need a term.</p>
        )}

        <form onSubmit={isDraftOrNew ? saveDraft : (event) => event.preventDefault()}>
          <Table label="Remaining courses" columns={['Course code', 'Course name', 'Credit hours', 'Term']}>
            {data.courseEligibility.filter((course) => !course.coveredByExitExam).map((course) => (
              <tr key={course.code}>
                <th scope="row">{course.code}</th>
                <td>{course.name}</td>
                <td>{course.creditHours}</td>
                <td>
                  {isDraftOrNew ? (
                    <Dropdown value={slotByCode[course.code] ?? ''} onChange={(event) => setSlot(course.code, event.target.value)}>
                      <option value="">Not assigned</option>
                      {SLOTS.map((slot) => {
                        const placeable = course.eligibleSlots.includes(slot) || slotByCode[course.code] === slot;
                        return <option key={slot} value={slot} disabled={!placeable}>
                          {SLOT_LABELS[slot]}{placeable ? '' : ' (not offered, or prerequisites not met)'}
                        </option>;
                      })}
                    </Dropdown>
                  ) : (SLOT_LABELS[course.assignedSlot] ?? 'Not assigned')}
                </td>
              </tr>
            ))}
          </Table>
          {isDraftOrNew && (
            <div className="admin-form-actions graduation-plan-actions">
              <Button variant="primary" type="submit" disabled={saving}>
                {saving ? 'Saving…' : data.plan ? 'Save changes' : 'Create draft'}
              </Button>
              {hasUnsavedAssignments && (
                <Button variant="quiet" type="button" disabled={saving} onClick={() => setSlotByCode(savedSlotByCode)}>
                  Discard changes
                </Button>
              )}
              {data.plan && data.plan.status === 'draft' && (
                <Button
                  type="button"
                  disabled={submitting || !data.canSubmit}
                  onClick={() => askConfirm({
                    tone: 'confirm', icon: Send, eyebrow: 'Submit graduation plan', irreversible: true,
                    title: 'Submit this graduation plan to the Coordinator?',
                    details: [
                      ['Courses assigned', data.plan.assignments?.length ?? Object.keys(slotByCode).length],
                      ['Status', 'Draft → Submitted'],
                    ],
                    effects: [
                      ['lost', 'You can’t edit or delete the plan while it awaits the Coordinator’s decision.'],
                      ['note', 'The Coordinator accepts or rejects it with a response note.'],
                    ],
                    confirmLabel: 'Submit plan',
                  }, () => submitPlan())}
                >
                  {submitting ? 'Submitting…' : 'Submit plan'}
                </Button>
              )}
              {data.plan?.status === 'draft' && <Button variant="danger-outline" disabled={deleting} onClick={() => setIsConfirmingDelete(true)}>
                {deleting ? 'Deleting…' : 'Delete draft'}
              </Button>}
            </div>
          )}
          {data.plan && data.plan.status === 'draft' && !data.canSubmit && (
            <p className="graduation-plan-submit-hint">
              Submit is disabled: {data.unassigned.length} course(s) still need a term{data.issues.length ? `, and ${data.issues.length} issue(s) remain` : ''}.
            </p>
          )}
        </form>
        {confirmDialog}
        {data.plan && isConfirmingDelete && <ConfirmDialog icon={Trash2} eyebrow="Delete draft" irreversible
          title="Delete this graduation plan draft?"
          effects={[
            ['lost', 'The draft and every course-to-term assignment in it.'],
            ['kept', 'Submitted plans and their decisions are not affected.'],
          ]}
          cancelLabel="Keep draft" confirmLabel="Delete draft"
          onDismiss={() => setIsConfirmingDelete(false)}
          onConfirm={() => { setIsConfirmingDelete(false); void deleteDraft(); }} />}
      </>}
    </section>
  );
}
