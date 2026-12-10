import { useEffect, useRef, useState } from 'react';
import ScheduleComparison from '../comparison/ScheduleComparison.jsx';
import { snapshotSchedule } from '../comparison/scheduleComparison.js';
import { ClipboardCheck, Lock, Plus, Trash2 } from 'lucide-react';
import Button from '../components/Button.jsx';
import Dropdown from '../components/Dropdown.jsx';
import LoadingState from '../components/LoadingState.jsx';
import MandatoryCourseSelectionPanel from '../academic/MandatoryCourseSelectionPanel.jsx';
import BachelorProjectPanel from '../academic/BachelorProjectPanel.jsx';
import DraftCreditSummary from '../academic/DraftCreditSummary.jsx';
import DraftPreferencesSummary from '../preferences/DraftPreferencesSummary.jsx';
import { meetingsFor } from '../swaps/ScheduleGrid.jsx';
import { semesterNumber } from '../utils/semester.js';
import './draftBuilder.css';

// Requirements 62-81 as one guided flow: 1 mandatory courses, 2 other courses, 3 lecture /
// tutorial / lab slots, 4 validation and submission. Every change is saved as it is made, so the
// advisor can leave and continue later (requirement 74). The server enforces every rule; the
// builder explains each rule before the advisor runs into it.
const SLOT_TYPES = ['Lecture', 'Tutorial', 'Lab'];
const slotLabel = (meetings) => meetings.map((m) => `${m.day.slice(0, 3)} ${m.startTime}–${m.endTime}`).join(', ');
const overlaps = (a, b) => a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime;

function Step({ number, title, state, summary, children }) {
  const label = { done: 'Done', current: 'In progress', locked: 'Locked', todo: 'To do' }[state];
  return (
    <section className={`draft-step is-${state}`} aria-labelledby={`draft-step-${number}`}>
      <header className="draft-step-header">
        <span className="draft-step-number" aria-hidden="true">{state === 'done' ? '✓' : number}</span>
        <div>
          <h2 id={`draft-step-${number}`}>{title}</h2>
          {summary && <p className="draft-step-summary">{summary}</p>}
        </div>
        <span className={`draft-step-state is-${state}`}>{label}</span>
      </header>
      <div className="draft-step-body">{children}</div>
    </section>
  );
}

// Mandatory courses that cannot be taken in this term: they stay mandatory and carry over.
function CarriedOverMandatory({ courses, finalYear }) {
  if (!courses?.length) return null;
  const needsPlan = finalYear && courses.some((course) => !course.reason.startsWith('covered by'));
  return (
    <div className="draft-carried" role="note">
      <p><strong>Carried over</strong> — still mandatory, but they can’t be taken this term, so they don’t block this draft:</p>
      <ul>
        {courses.map((course) => (
          <li key={course.courseCode}>
            <strong>{course.courseCode}</strong> {course.courseName}: {course.reason}
            {!course.reason.startsWith('covered by') && course.offeringSeasons?.length > 0 && ` (offered in ${course.offeringSeasons.join(' and ')})`}.
          </li>
        ))}
      </ul>
      {needsPlan && <p>This student is in their final year: place these in the graduation plan, or request an exit exam for a single failed course that can’t be placed before graduation (Academic record → Graduation plan / Request exit exam).</p>}
    </div>
  );
}

function CoursesStep({ studentId, data, locked, onReload, onSessionExpired, askConfirm }) {
  const { schedule, review } = data;
  const termId = schedule.term?._id || schedule.term?.id;
  const currentSemester = semesterNumber(data.student.currentSemester);
  const [eligible, setEligible] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState('');
  const [noOfferings, setNoOfferings] = useState(false);
  const base = `/api/eligible-other-courses/students/${encodeURIComponent(studentId)}/terms/${encodeURIComponent(termId)}`;

  useEffect(() => {
    if (!termId) return undefined;
    const controller = new AbortController();
    (async () => {
      try {
        const response = await fetch(base, { credentials: 'include', signal: controller.signal });
        if (response.status === 401) { onSessionExpired(); return; }
        const result = await response.json();
        // No published offering for this student's major and semester in the term: nothing to add.
        if (response.status === 404) { setEligible(null); setError(''); setNoOfferings(true); return; }
        if (!response.ok) throw new Error(result.error || 'Unable to load eligible courses.');
        setNoOfferings(false);
        setEligible(result.courses);
        setError('');
      } catch (failure) {
        if (!controller.signal.aborted) { setEligible([]); setError(failure.message); }
      }
    })();
    return () => controller.abort();
  }, [base, review.revision]);

  async function send(method, path, body, key) {
    setBusy(key);
    setError('');
    setMessage('');
    try {
      const response = await fetch(`${base}${path}`, {
        method, credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: review.revision, ...body }),
      });
      if (response.status === 401) { onSessionExpired(); return; }
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'The draft could not be updated.');
      const skipped = result.skipped?.length ? ` Not added: ${result.skipped.map((item) => `${item.code} (${item.reason})`).join('; ')}` : '';
      setMessage(`${result.message || 'Draft updated.'}${skipped}`);
      await onReload();
    } catch (failure) {
      setError(failure.message);
      await onReload();
    } finally {
      setBusy('');
    }
  }

  const inDraft = new Set(schedule.courses.map((course) => course.courseCode.toUpperCase()));
  const removable = new Set((review.removableCourseCodes ?? []).map((code) => code.toUpperCase()));
  const remaining = review.creditHours?.remaining ?? null;
  const available = (eligible ?? []).filter((course) => !inDraft.has(course.code.toUpperCase()));
  const isPlan = (course) => course.recommendedSemester === currentSemester && course.type !== 'elective';
  const groups = [
    [`Semester ${currentSemester ?? ''} plan`, available.filter(isPlan)],
    ['Electives', available.filter((course) => course.type === 'elective')],
    ['Other eligible courses', available.filter((course) => !isPlan(course) && course.type !== 'elective')],
  ].filter(([, rows]) => rows.length);
  const planToAdd = available.filter(isPlan);
  const lockReason = (course) => (remaining != null && course.creditHours > remaining
    ? `Needs ${course.creditHours - remaining} extra hour${course.creditHours - remaining === 1 ? '' : 's'}`
    : null);

  if (locked) return <p className="draft-step-locked"><Lock size={15} aria-hidden="true" /> Confirm the mandatory courses in step 1 first. They use the student’s allowance before any other course.</p>;

  return (
    <>
      <h3 className="draft-subheading">In this draft</h3>
      {schedule.courses.length ? (
        <ul className="draft-course-list">
          {schedule.courses.map((course) => {
            const code = course.courseCode.toUpperCase();
            const fixed = !removable.has(code);
            return (
              <li key={code}>
                <div><strong>{course.courseCode}</strong> {course.courseName}</div>
                <span className="draft-course-meta">{course.creditHours} h</span>
                {fixed
                  ? <span className="draft-tag">Mandatory</span>
                  : <Button compact variant="danger-outline" disabled={Boolean(busy)} aria-label={`Remove ${course.courseCode}`}
                    onClick={() => askConfirm({ tone: 'caution', subdued: true, icon: Trash2, eyebrow: 'Remove from draft', title: `Remove ${course.courseCode} from this draft?`,
                      effects: [['lost', 'Its assigned lecture, tutorial and lab seats are released.']], confirmLabel: 'Remove course', cancelLabel: 'Keep course' },
                    () => send('DELETE', `/courses/${encodeURIComponent(course.courseCode)}`, {}, code))}>
                    <Trash2 size={14} aria-hidden="true" /> Remove
                  </Button>}
              </li>
            );
          })}
        </ul>
      ) : <p className="draft-muted">No courses yet. Start with the student’s semester plan below.</p>}

      <div className="draft-subheading-row">
        <h3 className="draft-subheading">Add courses</h3>
        {planToAdd.length > 0 && (
          <Button variant="primary" disabled={Boolean(busy)} onClick={() => send('POST', '/plan-courses', {}, 'plan')}>
            <Plus size={15} aria-hidden="true" /> {busy === 'plan' ? 'Adding…' : `Add semester ${currentSemester} plan courses (${planToAdd.length})`}
          </Button>
        )}
      </div>
      <p className="draft-muted">Only courses offered this term whose prerequisites are met and that the student has not passed are listed. {remaining != null && `${remaining} credit hour${remaining === 1 ? '' : 's'} left in the allowance.`}</p>
      {error && <p className="schedule-assignment-error" role="alert">{error}</p>}
      {message && <p className="draft-notice" role="status">{message}</p>}
      {noOfferings ? (
        <p className="draft-muted">No courses are published in {schedule.term?.name || 'this term'} for this student’s major and semester, so there is nothing to add yet.</p>
      ) : eligible == null ? <LoadingState label="Loading eligible courses" /> : error ? null : !groups.length ? (
        <p className="draft-muted">Every eligible course is already in the draft.</p>
      ) : groups.map(([title, rows]) => (
        <div key={title} className="draft-course-group">
          <h4>{title}</h4>
          <ul className="draft-course-list">
            {rows.map((course) => {
              const reason = lockReason(course);
              return (
                <li key={course.code} className={reason ? 'is-locked' : ''}>
                  <div><strong>{course.code}</strong> {course.name}</div>
                  <span className="draft-course-meta">{course.creditHours} h{course.type ? ` · ${course.type === 'huma' ? 'humanities' : course.type}` : ''}</span>
                  {reason
                    ? <span className="draft-lock" title="Request extra hours for this student, then add the course once they are approved and settled."><Lock size={13} aria-hidden="true" /> {reason}</span>
                    : <Button compact disabled={Boolean(busy)} onClick={() => send('POST', '/courses', { courseCode: course.code }, course.code)}>
                      <Plus size={14} aria-hidden="true" /> {busy === course.code ? 'Adding…' : 'Add'}
                    </Button>}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </>
  );
}

function SlotsStep({ data, saving, onAction }) {
  const { schedule, review } = data;
  if (!schedule.courses.length) return <p className="draft-step-locked"><Lock size={15} aria-hidden="true" /> Add courses in step 2 first.</p>;

  // Every meeting already assigned, so each option can say what it would clash with.
  const assigned = schedule.courses.flatMap((course) => SLOT_TYPES.flatMap((type) => {
    const slot = course[type.toLowerCase()];
    return slot?.groupNumber ? meetingsFor(slot).map((meeting) => ({ ...meeting, owner: `${course.courseCode} ${type}`, key: `${course.course}:${type}` })) : [];
  }));

  return (
    <>
      <p className="draft-muted">Pick a group for each part of every course; it is saved straight away. Full groups and clashes are marked, and the server rejects both.</p>
      <div className="draft-slot-table" role="table" aria-label="Slot assignments">
        {schedule.courses.map((course) => {
          const offering = review.offerings.find((item) => String(item.course) === String(course.course));
          const types = SLOT_TYPES.filter((type) => offering?.groups.some((group) => group.type === type) || course[type.toLowerCase()]);
          return (
            <div className="draft-slot-row" role="row" key={course.courseCode}>
              <div className="draft-slot-course" role="rowheader"><strong>{course.courseCode}</strong><span>{course.courseName}</span></div>
              <div className="draft-slot-picks">
                {types.map((type) => {
                  const slotType = type.toLowerCase();
                  const current = course[slotType];
                  const path = `courses/${encodeURIComponent(String(course.course))}/slots/${slotType}`;
                  const options = (offering?.groups ?? []).filter((group) => group.type === type);
                  const others = assigned.filter((meeting) => meeting.key !== `${course.course}:${type}`);
                  return (
                    <label key={type} className={current?.groupNumber ? 'is-set' : 'is-missing'}>
                      <span>{type}</span>
                      <Dropdown value={current?.groupNumber || ''} disabled={saving}
                        onChange={(event) => {
                          const value = event.target.value;
                          if (value === (current?.groupNumber || '')) return;
                          if (!value) onAction(path, 'DELETE', {}, `${course.courseCode} ${slotType} removed.`);
                          else onAction(path, 'PUT', { groupNumber: value }, `${course.courseCode} ${slotType}: group ${value} assigned.`);
                        }}>
                        <option value="">Not assigned</option>
                        {options.map((group) => {
                          const meetings = meetingsFor(group);
                          const clash = others.find((other) => meetings.some((meeting) => overlaps(meeting, other)));
                          const isCurrent = current?.groupNumber === group.groupNumber;
                          const full = group.remainingCapacity === 0 && !isCurrent;
                          const note = full ? 'full' : clash ? `clashes with ${clash.owner}` : `${group.remainingCapacity} seats`;
                          return (
                            <option key={group.groupNumber} value={group.groupNumber} disabled={full || (Boolean(clash) && !isCurrent)}>
                              {`Group ${group.groupNumber} · ${slotLabel(meetings)} · ${note}`}
                            </option>
                          );
                        })}
                      </Dropdown>
                    </label>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

export default function DraftBuilder({ studentId, data, saving, actionError, actionMessage, onAction, onReload, onSessionExpired, askConfirm }) {
  const { schedule, review } = data;
  const comparisonBaseline = useRef(null);
  const comparisonKey = `${studentId}:${review.draftId}`;
  if (comparisonBaseline.current?.key !== comparisonKey) {
    comparisonBaseline.current = { key: comparisonKey, schedule: snapshotSchedule(schedule) };
  }
  const canEdit = review.canEdit;
  const mandatoryDone = review.mandatoryCourseSelectionCompleted;
  const courseCount = schedule.courses.length;
  const missingSlots = schedule.courses.filter((course) => {
    const offering = review.offerings.find((item) => String(item.course) === String(course.course));
    return SLOT_TYPES.some((type) => offering?.groups.some((group) => group.type === type) && !course[type.toLowerCase()]?.groupNumber);
  });
  const blocking = review.issues.length;
  const ready = schedule.status === 'ready_for_student_review';
  const termId = schedule.term?._id || schedule.term?.id;
  const carried = review.deferredMandatory ?? [];
  const finalYear = (semesterNumber(data.student.currentSemester) ?? 0) >= 9;
  const hasContent = courseCount > 0 || Boolean(schedule.bachelorProject?.season);

  const states = {
    mandatory: mandatoryDone ? 'done' : 'current',
    courses: !mandatoryDone ? 'locked' : hasContent ? 'done' : 'current',
    slots: !courseCount ? 'locked' : missingSlots.length ? 'current' : 'done',
    review: !hasContent ? 'locked' : blocking ? 'todo' : ready ? 'done' : 'current',
  };

  return (
    <div className="draft-builder no-print">
      <ScheduleComparison before={comparisonBaseline.current.schedule} after={schedule} busy={saving}
        beforeLabel="When this draft editor opened" afterLabel="Latest saved draft"
        note="Changes here autosave. This comparison updates after each successful save against the draft when you opened this editor. It is a comparison, not an undo or an unsaved preview. Leaving this editor starts a new baseline next time." />
      {review.creditHours && (
        <div className="draft-credit-bar">
          <DraftCreditSummary {...review.creditHours} />
        </div>
      )}
      <div className="draft-builder-layout">
        <div className="draft-steps">
          <Step number={1} title="Mandatory courses" state={states.mandatory}
            summary={`${mandatoryDone ? 'Confirmed. Change the selection below if needed.' : 'Failed and unattended courses come first and use the allowance before anything else.'}${carried.length ? ` ${carried.length} carried over to a later term.` : ''}`}>
            {canEdit && <MandatoryCourseSelectionPanel studentId={studentId} draftId={review.draftId} revision={review.revision}
              showCreditSummary={false} embedded onSessionExpired={onSessionExpired} onSaved={onReload} />}
            <CarriedOverMandatory courses={carried} finalYear={finalYear} />
            <p className="draft-muted">To drop a mandatory course (makeup eligibility, over 157 hours, restricted pairs), use Schedule tools → Mandatory-course candidates to request a removal.</p>
          </Step>

          <Step number={2} title="Courses" state={states.courses}
            summary={courseCount ? `${courseCount} course${courseCount === 1 ? '' : 's'} · ${review.creditHours?.selected ?? 0} credit hours` : 'Add the student’s semester plan or individual courses.'}>
            {canEdit && <CoursesStep studentId={studentId} data={data} locked={!mandatoryDone} onReload={onReload}
              onSessionExpired={onSessionExpired} askConfirm={askConfirm} />}
          </Step>

          <Step number={3} title="Lecture, tutorial and lab slots" state={states.slots}
            summary={!courseCount ? 'Available once courses are added.' : missingSlots.length
              ? `${missingSlots.length} course${missingSlots.length === 1 ? '' : 's'} still missing a slot: ${missingSlots.map((course) => course.courseCode).join(', ')}`
              : 'Every course has all its slots.'}>
            {canEdit && <SlotsStep data={data} saving={saving} onAction={onAction} />}
          </Step>

          <Step number={4} title="Review and submit" state={states.review}
            summary={ready ? 'Ready for Student Review: the student can see it and request slot changes.' : blocking ? `${blocking} issue${blocking === 1 ? '' : 's'} to resolve before submitting.` : 'No validation issues.'}>
            {review.issues.length > 0 && <ul className="draft-issues">{review.issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>}
            <CarriedOverMandatory courses={carried} finalYear={finalYear} />
            {review.pendingSlotChanges > 0 && (
              <p className="draft-notice" role="status">
                {review.pendingSlotChanges === 1 ? 'A slot-change request is' : `${review.pendingSlotChanges} slot-change requests are`} waiting for a decision. Decide {review.pendingSlotChanges === 1 ? 'it' : 'them'} from Slot-change requests before processing.
              </p>
            )}
            {actionError && <p className="schedule-assignment-error" role="alert">{actionError}</p>}
            {actionMessage && <p className="draft-notice" role="status">{actionMessage}</p>}
            {canEdit && (
              <div className="draft-actions">
                <Button variant={ready ? 'secondary' : 'primary'} disabled={saving || !review.complete || ready}
                  onClick={() => onAction('review-ready', 'POST', {})}>
                  {ready ? 'Marked ready for review' : 'Mark Ready for Student Review'}
                </Button>
                <Button variant={ready ? 'primary' : 'secondary'} disabled={saving || !review.complete || review.pendingSlotChanges > 0}
                  onClick={() => askConfirm({
                    tone: 'confirm', subdued: true, icon: ClipboardCheck, eyebrow: 'Process schedule',
                    title: `Process ${data.student.fullName}'s schedule?`,
                    details: [['Student', `${data.student.fullName}${data.student.studentId ? ` · ${data.student.studentId}` : ''}`],
                      ['Term', schedule.term?.name ?? '—'], ['Courses', `${courseCount} (${review.creditHours?.selected ?? 0} credit hours)`]],
                    effects: [['note', 'It becomes the student’s processed schedule and they are notified.'],
                      ['kept', 'You can reopen it later, with a reason, if it needs changes.']],
                    confirmLabel: 'Process schedule',
                  }, () => onAction('process', 'POST', {}))}>
                  Process schedule
                </Button>
              </div>
            )}
            <p className="draft-muted">Every change above is saved as you make it, so you can leave and continue this draft later.</p>
          </Step>
        </div>

        <aside className="draft-aside" aria-label="Student context">
          {termId && <DraftPreferencesSummary studentId={studentId} termId={termId} onSessionExpired={onSessionExpired} />}
          {canEdit && <BachelorProjectPanel studentId={studentId} revision={review.revision} onSessionExpired={onSessionExpired} onSaved={onReload} />}
        </aside>
      </div>
    </div>
  );
}
