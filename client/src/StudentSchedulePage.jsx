import Button from './components/Button.jsx';
import { isOnCycle, seasonOf, semesterNumber } from './utils/semester.js';
import { useConfirm } from './components/ConfirmDialog.jsx';
import { ClipboardCheck } from 'lucide-react';

import useNavigationState from './hooks/useNavigationState.js';
import Dropdown from './components/Dropdown.jsx';
import LoadingState from './components/LoadingState.jsx';
import { useEffect, useRef, useState } from 'react';
import MandatoryCourseSelectionPanel from './academic/MandatoryCourseSelectionPanel.jsx';
import BachelorProjectPanel from './academic/BachelorProjectPanel.jsx';
import DraftCreditSummary from './academic/DraftCreditSummary.jsx';

import ScheduleGrid, { meetingsFor as meetingsOf } from './swaps/ScheduleGrid.jsx';

export default function StudentSchedulePage({
  onBack,
  onSessionExpired,
  studentId,
}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const draftEditorRef = useRef(null);
  const [selectedCourseCode, setSelectedCourseCode] =
    useNavigationState('');
  const [editing, setEditing] = useState(false);
  const [assignments, setAssignments] = useState([]);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [reopenReason, setReopenReason] = useState('');

  async function load() {
    setLoading(true);
    setError('');

    try {
      const response = await fetch(
        studentId
          ? `/api/student-schedule/students/${encodeURIComponent(studentId)}/current`
          : '/api/student-schedule/me/current',
        { credentials: 'include' }
      );

      const result = await response.json();

      if (response.status === 401) {
        onSessionExpired();
        return;
      }

      if (!response.ok) {
        throw new Error(
          result.error || 'Unable to load your schedule.'
        );
      }

      setData(result);

      setAssignments(
        result.schedule.courses.map((course) => ({
          course: String(course.course),
          lectureGroup: course.lecture?.groupNumber || '',
          tutorialGroup: course.tutorial?.groupNumber || '',
          labGroup: course.lab?.groupNumber || '',
        }))
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setData(null);
    void load();
  }, [studentId]);

  useEffect(() => {
    if (editing) {
      draftEditorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [editing, data]);

  const [confirmDialog, askConfirm] = useConfirm();

  async function saveAction(
    path,
    method,
    body,
    successMessage = ''
  ) {
    setSaving(true);
    setActionError('');
    setActionMessage('');

    try {
      const response = await fetch(
        `/api/student-schedule/students/${encodeURIComponent(studentId)}/${path}`,
        {
          method,
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            revision:
              data.review?.revision ??
              data.processing?.revision,
            ...body,
          }),
        }
      );

      if (response.status === 401) {
        onSessionExpired();
        return;
      }

      const result = await response.json();

      if (!response.ok) {
        const message = [result.error, ...(result.issues || [])].join(' ');
        if (response.status === 409) await load();
        throw new Error(message);
      }

      setEditing(false);
      await load();
      setReopenReason('');
      setActionMessage(
        successMessage || result.message || ''
      );
    } catch (failure) {
      setActionError(failure.message);
    } finally {
      setSaving(false);
    }
  }

  const printSchedule = () => window.print();

  if (loading) {
    return (
      <section className="student-schedule-page">
        <LoadingState label="Loading weekly schedule" />
      </section>
    );
  }

  if (error) {
    return (
      <section className="student-schedule-page">
        <div className="page-heading-row">
          <div>
            <h1>Weekly schedule</h1>
          </div>

          <Button
            variant="quiet"
            type="button"
            onClick={onBack}
          >
            Back to overview
          </Button>
        </div>

        <div className="profile-error">
          <p>{error}</p>
          <Button
            type="button"
            onClick={load}
          >
            Try again
          </Button>
        </div>
      </section>
    );
  }

  const schedule = data.schedule;

  const statusLabel =
    schedule.status === 'processed'
      ? 'Processed schedule'
      : schedule.status === 'ready_for_student_review'
        ? 'Ready for Student Review'
        : 'Draft schedule';

  // Off-cycle students (e.g. semester 4 in a Winter term) aren't on the regular odd/even path.
  const scheduleSeason = seasonOf(schedule.term);
  const studentSemester = semesterNumber(data.student.currentSemester);
  const offCycle = ['Winter', 'Spring'].includes(scheduleSeason) && studentSemester >= 1 && !isOnCycle(scheduleSeason, studentSemester);

  const totalCredits = schedule.courses.reduce(
    (sum, course) => sum + Number(course.creditHours || 0),
    0
  );

  const selectedCourse =
    schedule.courses.find(
      (course) => course.courseCode === selectedCourseCode
    ) || schedule.courses[0];

  return (
    <section
      className="student-schedule-page"
      aria-labelledby="schedule-title"
    >
      {confirmDialog}
      <div className="page-heading-row no-print">
        <div>
          <h1 id="schedule-title">{statusLabel}</h1>

          <p>
            {data.student.fullName} ·{' '}
            {data.student.studentId || 'Student'}
            {' · '}
            {schedule.groupNumber
              ? `Group ${schedule.groupNumber}`
              : ''}
          </p>
        </div>

        <div className="schedule-page-actions">
          <Button
            type="button"
            onClick={printSchedule}
          >
            Download / print
          </Button>

          <Button
            type="button"
            onClick={onBack}
          >
            Back to overview
          </Button>
        </div>
      </div>

      <div className="print-header">
        <h1>
          {data.student.fullName} — {statusLabel}
        </h1>

        <p>
          {data.student.studentId || ''} ·{' '}
          {data.student.major || ''}
          {' · '}
          {data.student.currentSemester || ''}
          {schedule.bachelorProject
            ? ` · Bachelor project: ${schedule.bachelorProject.season}`
            : ''}
        </p>
      </div>

      {schedule.status !== 'processed' && <p className="schedule-status-note">This draft is provisional.</p>}
      {offCycle && (
        <p className="schedule-status-note is-off-cycle no-print" role="note">
          Off-cycle student: semester {studentSemester} in a {scheduleSeason} term ({scheduleSeason} normally runs {scheduleSeason === 'Winter' ? 'odd' : 'even'} semesters).
          Check their mandatory and eligible courses carefully: the regular semester plan may not line up.
        </p>
      )}

      {data.processing?.canReopen && (
        <form
          className="course-detail-card reopen-schedule-form no-print"
          onSubmit={(event) => {
            event.preventDefault();
            saveAction('reopen', 'POST', {
              reason: reopenReason,
            });
          }}
        >
          <div className="reopen-schedule-heading">
            <h2>Reopen processed schedule</h2>
            <p>Reopening turns the processed schedule back into an editable draft. The reason is kept in the schedule's activity history.</p>
          </div>

          <div className="admin-field">
            <label htmlFor="reopen-reason">Reason for reopening</label>
            <textarea
              id="reopen-reason"
              rows={3}
              required
              maxLength={2000}
              value={reopenReason}
              disabled={saving}
              placeholder="For example: the student failed a prerequisite and needs a different course."
              onChange={(event) =>
                setReopenReason(event.target.value)
              }
            />
            <small className="reopen-reason-count">{reopenReason.length} / 2000</small>
          </div>

          <div className="reopen-schedule-actions">
            <Button
              variant="primary"
              type="submit"
              disabled={saving || !reopenReason.trim()}
            >
              Reopen schedule
            </Button>
          </div>

          {actionError && (
            <p
              className="schedule-assignment-error"
              role="alert"
            >
              {actionError}
            </p>
          )}
        </form>
      )}

      {!data.review && actionMessage && (
        <p role="status">{actionMessage}</p>
      )}

      {data.review && (
        <section
          className="course-detail-card no-print"
          aria-label="Draft review"
        >
          <h2>Draft review</h2>

          {data.review.canEdit && data.review.creditHours && (
            <DraftCreditSummary
              selected={data.review.creditHours.selected}
              allowed={data.review.creditHours.allowed}
              extra={data.review.creditHours.extra}
              remaining={data.review.creditHours.remaining}
            />
          )}

          <section aria-labelledby="draft-validation-issues-heading">
            <h3 id="draft-validation-issues-heading">Validation issues</h3>
            {data.review.issues.length > 0 ? (
              <ul>
                {data.review.issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            ) : (
              <p>No validation issues found.</p>
            )}
          </section>

          {actionError && (
            <p
              className="schedule-assignment-error"
              role="alert"
            >
              {actionError}
            </p>
          )}

          {actionMessage && (
            <p role="status">{actionMessage}</p>
          )}

          {/* Requirement 80: slot-change requests must be decided before processing. */}
          {data.review.canEdit && data.review.pendingSlotChanges > 0 && (
            <p className="schedule-status-note" role="status">
              {data.review.pendingSlotChanges === 1 ? 'A slot-change request is' : `${data.review.pendingSlotChanges} slot-change requests are`} waiting for a decision.
              {' '}Approve or reject {data.review.pendingSlotChanges === 1 ? 'it' : 'them'} from Slot-change requests before processing this schedule.
            </p>
          )}

          {data.review.canEdit && (
            <div className="schedule-page-actions">
              {/* One primary action: marking ready until the student can review, then processing. */}
              <Button
                variant={schedule.status === 'ready_for_student_review' ? 'secondary' : 'primary'}
                type="button"
                disabled={
                  saving ||
                  !data.review.complete ||
                  schedule.status ===
                    'ready_for_student_review'
                }
                onClick={() =>
                  saveAction('review-ready', 'POST', {})
                }
              >
                Mark Ready for Student Review
              </Button>

              <Button
                type="button"
                disabled={saving}
                aria-expanded={editing}
                aria-controls="draft-assignment-editor"
                onClick={() => setEditing(!editing)}
              >
                {editing ? 'Cancel editing' : 'Edit draft assignments'}
              </Button>

              <Button
                variant={schedule.status === 'ready_for_student_review' ? 'primary' : 'secondary'}
                type="button"
                disabled={
                  saving || !data.review.complete || data.review.pendingSlotChanges > 0
                }
                title={data.review.pendingSlotChanges > 0 ? 'Decide the pending slot-change requests first' : undefined}
                onClick={() => askConfirm({
                  tone: 'confirm', icon: ClipboardCheck, eyebrow: 'Process schedule',
                  title: `Process ${data.student.fullName}'s schedule?`,
                  details: [
                    ['Student', `${data.student.fullName}${data.student.studentId ? ` · ${data.student.studentId}` : ''}`],
                    ['Term', schedule.term?.name ?? '—'],
                    ['Courses', `${schedule.courses.length} (${totalCredits} credit hours)`],
                  ],
                  effects: [
                    ['note', 'It becomes the student’s processed schedule and they are notified.'],
                    ['kept', 'You can reopen it later, with a reason, if it needs changes.'],
                  ],
                  confirmLabel: 'Process schedule',
                }, () => saveAction('process', 'POST', {}))}
              >
                Process schedule
              </Button>
            </div>
          )}

          {data.review.canEdit && (
            <MandatoryCourseSelectionPanel
              studentId={studentId}
              draftId={data.review.draftId}
              revision={data.review.revision}
              showCreditSummary={Boolean(data.review.creditHours)}
              onSessionExpired={onSessionExpired}
              onSaved={load}
            />
          )}

          {data.review.canEdit && (
            <BachelorProjectPanel
              studentId={studentId}
              revision={data.review.revision}
              onSessionExpired={onSessionExpired}
              onSaved={load}
            />
          )}

          {editing && data.review.canEdit && (
            <form
              id="draft-assignment-editor"
              ref={draftEditorRef}
              onSubmit={(event) => {
                event.preventDefault();
                saveAction('draft-groups', 'PUT', {
                  courses: assignments,
                });
              }}
            >
              <p>
                You can save this draft before every course has its required groups.
                It will remain open for you to continue editing later.
              </p>

              <div className="schedule-slot-editor">
                {schedule.courses.length > 0 ? (
                  <label>
                    Choose a course
                    <Dropdown
                      value={
                        selectedCourse?.courseCode || ''
                      }
                      onChange={(event) =>
                        setSelectedCourseCode(
                          event.target.value
                        )
                      }
                    >
                      {schedule.courses.map((course) => (
                        <option
                          key={course.courseCode}
                          value={course.courseCode}
                        >
                          {course.courseCode} —{' '}
                          {course.courseName}
                        </option>
                      ))}
                    </Dropdown>
                  </label>
                ) : (
                  <p>
                    No courses are in this draft yet.
                    Add a course before viewing
                    its available slots.
                  </p>
                )}
              </div>

              {assignments.map(
                (assignment, index) => {
                  const course =
                    schedule.courses.find(
                      (item) =>
                        String(item.course) ===
                        assignment.course
                    );

                  if (
                    !course ||
                    course.courseCode !==
                      selectedCourse?.courseCode
                  ) {
                    return null;
                  }

                  const offering =
                    data.review.offerings.find(
                      (item) =>
                        String(item.course) ===
                        assignment.course
                    );

                  return (
                    <fieldset key={assignment.course}>
                      <legend>
                        {offering?.code ||
                          course.courseCode}
                      </legend>

                      {[
                        'Lecture',
                        'Tutorial',
                        'Lab',
                      ].map((type) => {
                        const groups =
                          offering?.groups.filter(
                            (group) =>
                              group.type === type
                          ) || [];

                        const slotType =
                          type.toLowerCase();

                        const assigned =
                          course[slotType];

                        if (
                          !groups.length &&
                          !assigned
                        ) {
                          return null;
                        }

                        const key =
                          `${slotType}Group`;

                        const slotPath =
                          `courses/${encodeURIComponent(
                            assignment.course
                          )}/slots/${slotType}`;

                        return (
                          <div
                            className="schedule-slot-editor"
                            key={type}
                          >
                            <label>
                              {type} group

                              <Dropdown
                                disabled={saving}
                                value={assignment[key]}
                                onChange={(event) =>
                                  setAssignments(
                                    (current) =>
                                      current.map(
                                        (item, i) =>
                                          i === index
                                            ? {
                                                ...item,
                                                [key]:
                                                  event
                                                    .target
                                                    .value,
                                              }
                                            : item
                                      )
                                  )
                                }
                              >
                                <option value="">
                                  Not assigned
                                </option>

                                {groups.map(
                                  (group) => (
                                    <option
                                      key={
                                        group.groupNumber
                                      }
                                      value={
                                        group.groupNumber
                                      }
                                      disabled={
                                        group.remainingCapacity ===
                                          0 &&
                                        assigned?.groupNumber !==
                                          group.groupNumber
                                      }
                                    >
                                      Group{' '}
                                      {group.groupNumber}
                                      {' — '}
                                      {meetingsOf(
                                        group
                                      )
                                        .map(
                                          (meeting) =>
                                            `${meeting.day} ${meeting.startTime}–${meeting.endTime}`
                                        )
                                        .join(', ')}
                                      {' | '}
                                      {
                                        group.remainingCapacity
                                      }{' '}
                                      seats left
                                    </option>
                                  )
                                )}
                              </Dropdown>
                            </label>

                            <p>
                              Currently assigned:{' '}
                              {assigned
                                ? `Group ${assigned.groupNumber}`
                                : 'Not assigned'}
                            </p>

                            <div className="schedule-page-actions">
                              <Button
                                variant="primary"
                                type="button"
                                disabled={
                                  saving ||
                                  !assignment[key] ||
                                  assignment[key] ===
                                    assigned?.groupNumber
                                }
                                onClick={() =>
                                  saveAction(
                                    slotPath,
                                    'PUT',
                                    {
                                      groupNumber:
                                        assignment[key],
                                    },
                                    `${type} slot saved. Review approval was cleared.`
                                  )
                                }
                              >
                                {assigned
                                  ? `Save ${slotType} change`
                                  : `Assign ${slotType}`}
                              </Button>

                              {assigned && (
                                <Button
                                  variant="danger-outline"
                                  type="button"
                                  disabled={saving}
                                  onClick={() =>
                                    saveAction(
                                      slotPath,
                                      'DELETE',
                                      {},
                                      `${type} slot removed. Review approval was cleared.`
                                    )
                                  }
                                >
                                  Remove {slotType}
                                </Button>
                              )}
                            </div>
                          </div>
                        );
                      })}

                      <Button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          saveAction(
                            `courses/${encodeURIComponent(
                              assignment.course
                            )}/groups`,
                            'PUT',
                            assignment
                          )
                        }
                      >
                        Save slots for this course
                      </Button>
                    </fieldset>
                  );
                }
              )}

              <p>
                Choose a course to view its available
                lecture, tutorial and lab groups with
                remaining capacities. Removing a
                required slot makes the draft
                incomplete. Changes clear the
                current review approval.
              </p>

              <Button
                variant="primary"
                type="submit"
                disabled={
                  saving || !assignments.length
                }
              >
                Save draft and continue later
              </Button>
            </form>
          )}
        </section>
      )}

      <section className="schedule-summary">
        <div>
          <span>Academic term</span>
          <strong>
            {schedule.term?.name ||
              'Processed term'}
          </strong>
        </div>

        <div>
          <span>Registered courses</span>
          <strong>
            {schedule.courses.length}
          </strong>
        </div>

        <div>
          <span>Total credit hours</span>
          <strong>{totalCredits}</strong>
        </div>

        <div>
          <span>Schedule group</span>
          <strong>
            {schedule.groupNumber || '—'}
          </strong>
        </div>

        {schedule.bachelorProject && (
          <div>
            <span>Bachelor project</span>
            <strong>
              {schedule.bachelorProject.season}
            </strong>
          </div>
        )}
      </section>

      <section
        className="weekly-schedule-section weekly-schedule-primary"
        aria-labelledby="weekly-title"
      >
        <div className="section-heading">
          <div>
            <h2 id="weekly-title">
              Weekly timetable
            </h2>
          </div>
        </div>

        <ScheduleGrid courses={schedule.courses} />
      </section>

      <section
        className="registered-courses-section"
        aria-labelledby="registered-courses-title"
      >
        <div className="section-heading">
          <div>
            <h2 id="registered-courses-title">
              Registered courses
            </h2>
          </div>
        </div>

        <div className="schedule-table-wrap">
          <table className="schedule-table">
            <thead>
              <tr>
                <th>Course</th>
                <th>Course name</th>
                <th>Credits</th>
                <th>Assigned groups</th>
              </tr>
            </thead>

            <tbody>
              {schedule.courses.map(
                (course) => (
                  <tr
                    key={
                      String(course.course) +
                      course.courseCode
                    }
                  >
                    <td>
                      <strong>
                        {course.courseCode}
                      </strong>
                    </td>

                    <td>
                      {course.courseName}
                    </td>

                    <td>
                      {course.creditHours}
                    </td>

                    <td>
                      {[
                        course.lecture &&
                          `L ${course.lecture.groupNumber}`,
                        course.tutorial &&
                          `T ${course.tutorial.groupNumber}`,
                        course.lab &&
                          `Lab ${course.lab.groupNumber}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </td>
                  </tr>
                )
              )}
            </tbody>

            <tfoot>
              <tr>
                <th colSpan="2">
                  Total registered credit hours
                </th>
                <th>{totalCredits}</th>
                <th />
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <section
        className="course-details-section"
        aria-labelledby="course-details-title"
      >
        <div className="section-heading">
          <div>
            <h2 id="course-details-title">
              Course details
            </h2>
          </div>

          {schedule.courses.length > 0 && (
            <label className="course-picker">
              Select a registered course

              <Dropdown
                value={
                  selectedCourse?.courseCode ||
                  ''
                }
                onChange={(event) =>
                  setSelectedCourseCode(
                    event.target.value
                  )
                }
              >
                {schedule.courses.map(
                  (course) => (
                    <option
                      key={course.courseCode}
                      value={
                        course.courseCode
                      }
                    >
                      {course.courseCode} —{' '}
                      {course.courseName}
                    </option>
                  )
                )}
              </Dropdown>
            </label>
          )}
        </div>

        {selectedCourse && (
          <article className="course-detail-card selected-course-detail">
            <div>
              <strong>
                {selectedCourse.courseCode}
              </strong>

              <h3>
                {selectedCourse.courseName}
              </h3>

              <span>
                {selectedCourse.creditHours}{' '}
                credit hours
              </span>
            </div>

            <div className="course-slot-list">
              {[
                [
                  'Lecture',
                  selectedCourse.lecture,
                ],
                [
                  'Tutorial',
                  selectedCourse.tutorial,
                ],
                [
                  'Lab',
                  selectedCourse.lab,
                ],
              ]
                .filter(
                  ([, slot]) => slot
                )
                .flatMap(
                  ([label, slot]) =>
                    meetingsOf(slot).map(
                      (meeting, index) => (
                        <div
                          key={`${label}-${index}`}
                        >
                          <b>
                            {label}{' '}
                            {slot.groupNumber}
                          </b>

                          <span>
                            {meeting.day} ·{' '}
                            {meeting.startTime}–
                            {meeting.endTime} ·{' '}
                            {meeting.room}
                          </span>
                        </div>
                      )
                    )
                )}
            </div>
          </article>
        )}
      </section>

      <p className="schedule-generated">
        {schedule.processedAt
          ? `Processed ${new Date(
              schedule.processedAt
            ).toLocaleString()}`
          : `Draft updated ${
              schedule.updatedAt
                ? new Date(
                    schedule.updatedAt
                  ).toLocaleString()
                : '—'
            }`}.
      </p>
    </section>
  );
}
