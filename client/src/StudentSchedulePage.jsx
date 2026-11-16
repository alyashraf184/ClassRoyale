
import useNavigationState from './hooks/useNavigationState.js';
import Dropdown from './components/Dropdown.jsx';
import LoadingState from './components/LoadingState.jsx';
import { useEffect, useMemo, useState } from 'react';
import MandatoryCourseSelectionPanel from './academic/MandatoryCourseSelectionPanel.jsx';
import BachelorProjectPanel from './academic/BachelorProjectPanel.jsx';

const meetingsOf = (slot) =>
  !slot ? [] : slot.meetings?.length ? slot.meetings : [slot];

const dayOrder = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export default function StudentSchedulePage({
  onBack,
  onSessionExpired,
  studentId,
}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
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
        throw new Error(
          [result.error, ...(result.issues || [])].join(' ')
        );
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

  const slots = useMemo(() => {
    if (!data?.schedule?.courses) return [];

    return data.schedule.courses.flatMap((course) =>
      ['lecture', 'tutorial', 'lab'].flatMap((type) =>
        meetingsOf(course[type])
          .filter((meeting) => meeting.day && meeting.startTime)
          .map((meeting) => ({
            ...meeting,
            groupNumber: course[type].groupNumber,
            type,
            courseCode: course.courseCode,
            courseName: course.courseName,
          }))
      )
    );
  }, [data]);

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
            <p className="eyebrow">MY SCHEDULE</p>
            <h1>Weekly schedule</h1>
          </div>

          <button
            className="text-button"
            type="button"
            onClick={onBack}
          >
            Back to overview
          </button>
        </div>

        <div className="profile-error">
          <p>{error}</p>
          <button
            className="text-button"
            type="button"
            onClick={load}
          >
            Try again
          </button>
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
      <div className="page-heading-row no-print">
        <div>
          <p className="eyebrow">MY SCHEDULE</p>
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
          <button
            type="button"
            onClick={printSchedule}
          >
            Download / print
          </button>

          <button
            className="text-button"
            type="button"
            onClick={onBack}
          >
            Back to overview
          </button>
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

      <p className="schedule-status-note">
        {schedule.status !== 'processed'
          ? 'This draft is not final.'
          : 'Final processed schedule.'}
      </p>

      {data.processing?.canReopen && (
        <form
          className="course-detail-card no-print"
          onSubmit={(event) => {
            event.preventDefault();
            saveAction('reopen', 'POST', {
              reason: reopenReason,
            });
          }}
        >
          <h2>Reopen processed schedule</h2>

          <label>
            Reason for reopening
            <textarea
              required
              maxLength={2000}
              value={reopenReason}
              disabled={saving}
              onChange={(event) =>
                setReopenReason(event.target.value)
              }
            />
          </label>

          <button
            className="schedule-action-button"
            type="submit"
            disabled={saving || !reopenReason.trim()}
          >
            Reopen schedule
          </button>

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

          {data.review.issues.length > 0 && (
            <ul>
              {data.review.issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          )}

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

          {data.review.canEdit && (
            <div className="schedule-page-actions">
              <button
                className="schedule-action-button"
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
              </button>

              <button
                className="schedule-action-button schedule-action-button-secondary"
                type="button"
                disabled={saving}
                onClick={() => setEditing(!editing)}
              >
                Edit draft assignments
              </button>

              <button
                className="schedule-action-button"
                type="button"
                disabled={
                  saving || !data.review.complete
                }
                onClick={() =>
                  saveAction('process', 'POST', {})
                }
              >
                Process schedule
              </button>
            </div>
          )}

          {data.review.canEdit && (
            <MandatoryCourseSelectionPanel
              studentId={studentId}
              draftId={data.review.draftId}
              revision={data.review.revision}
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
              onSubmit={(event) => {
                event.preventDefault();
                saveAction('draft-groups', 'PUT', {
                  courses: assignments,
                });
              }}
            >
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
                              <button
                                className="schedule-action-button"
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
                              </button>

                              {assigned && (
                                <button
                                  className="schedule-action-button schedule-action-button-danger"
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
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}

                      <button
                        className="schedule-action-button schedule-action-button-secondary"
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
                      </button>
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

              <button
                className="schedule-action-button"
                type="submit"
                disabled={
                  saving || !assignments.length
                }
              >
                Save draft assignments
              </button>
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
            <p className="eyebrow">
              WEEKLY VIEW
            </p>
            <h2 id="weekly-title">
              Your week at a glance
            </h2>
          </div>
        </div>

        <div className="weekly-grid">
          {dayOrder.map((day) => (
            <div
              className="weekly-day"
              key={day}
            >
              <h3>{day}</h3>

              {slots
                .filter(
                  (slot) => slot.day === day
                )
                .sort((a, b) =>
                  a.startTime.localeCompare(
                    b.startTime
                  )
                )
                .map((slot, index) => (
                  <article
                    className="weekly-slot"
                    key={`${day}-${slot.courseCode}-${slot.type}-${index}`}
                  >
                    <strong>
                      {slot.courseCode}
                    </strong>
                    <span>
                      {slot.courseName}
                    </span>
                    <span>
                      {slot.type} ·{' '}
                      {slot.groupNumber}
                    </span>
                    <span>
                      {slot.startTime}–
                      {slot.endTime}
                    </span>
                    <span>{slot.room}</span>
                  </article>
                ))}

              {!slots.some(
                (slot) => slot.day === day
              ) && (
                <p className="day-off">
                  Day off
                </p>
              )}
            </div>
          ))}
        </div>
      </section>

      <section
        className="registered-courses-section"
        aria-labelledby="registered-courses-title"
      >
        <div className="section-heading">
          <div>
            <p className="eyebrow">
              COURSE REGISTRATION
            </p>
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
            <p className="eyebrow">
              COURSE INFORMATION
            </p>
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
