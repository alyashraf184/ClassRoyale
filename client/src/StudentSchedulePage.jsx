import Button from './components/Button.jsx';
import { isOnCycle, seasonOf, semesterNumber } from './utils/semester.js';
import { useConfirm } from './components/ConfirmDialog.jsx';

import useNavigationState from './hooks/useNavigationState.js';
import Dropdown from './components/Dropdown.jsx';
import LoadingState from './components/LoadingState.jsx';
import { useEffect, useState } from 'react';
import DraftBuilder from './advising/DraftBuilder.jsx';

import ScheduleGrid, { meetingsFor as meetingsOf } from './swaps/ScheduleGrid.jsx';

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

  function printSchedule() {
    const previousTitle = document.title;
    document.title = [data?.student?.fullName, data?.schedule?.term?.name, 'schedule'].filter(Boolean).join(' – ');
    const restore = () => { document.title = previousTitle; window.removeEventListener('afterprint', restore); };
    window.addEventListener('afterprint', restore);
    window.print();
  }

  // Only the first load replaces the page; later refreshes (after every draft change) update it
  // in place, so the builder keeps its messages and the advisor keeps their scroll position.
  if (loading && !data) {
    return (
      <section className="student-schedule-page">
        <LoadingState label="Loading weekly schedule" />
      </section>
    );
  }

  if (error && !data) {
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
      <div className="page-heading-row">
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

        <div className="schedule-page-actions no-print">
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
        <DraftBuilder
          studentId={studentId}
          data={data}
          saving={saving}
          actionError={actionError}
          actionMessage={actionMessage}
          onAction={saveAction}
          onReload={load}
          onSessionExpired={onSessionExpired}
          askConfirm={askConfirm}
        />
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
        className="weekly-schedule-section weekly-schedule-primary printable-schedule"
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
