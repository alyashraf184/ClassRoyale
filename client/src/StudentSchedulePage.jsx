import { useEffect, useMemo, useState } from 'react';

function slotKey(slot) {
  return slot ? `${slot.day}-${slot.startTime}` : null;
}

const dayOrder = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

<<<<<<< HEAD
export default function StudentSchedulePage({ onBack, onSessionExpired, studentId }) {
=======
export default function StudentSchedulePage({ onBack, onSessionExpired }) {
>>>>>>> origin/main
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedCourseCode, setSelectedCourseCode] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
<<<<<<< HEAD
      const response = await fetch(studentId ? `/api/student-schedule/students/${encodeURIComponent(studentId)}/current` : '/api/student-schedule/me/current', { credentials: 'include' });
=======
      const response = await fetch('/api/student-schedule/me/processed-schedule', { credentials: 'include' });
>>>>>>> origin/main
      const result = await response.json();
      if (response.status === 401) {
        onSessionExpired();
        return;
      }
      if (!response.ok) throw new Error(result.error || 'Unable to load your schedule.');
      setData(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

<<<<<<< HEAD
  useEffect(() => { setData(null); void load(); }, [studentId]);
=======
  useEffect(() => { void load(); }, []);
>>>>>>> origin/main

  const slots = useMemo(() => {
    if (!data?.schedule?.courses) return [];
    return data.schedule.courses.flatMap((course) =>
<<<<<<< HEAD
      ['lecture', 'tutorial', 'lab'].filter((type) => course[type]?.day && course[type]?.startTime).map((type) => ({
=======
      ['lecture', 'tutorial', 'lab'].filter((type) => course[type]).map((type) => ({
>>>>>>> origin/main
        ...course[type],
        type,
        courseCode: course.courseCode,
        courseName: course.courseName,
      })),
    );
  }, [data]);

  const printSchedule = () => window.print();

<<<<<<< HEAD
  if (loading) return <section className="student-schedule-page"><p role="status">Loading weekly schedule…</p></section>;
=======
  if (loading) return <section className="student-schedule-page"><p role="status">Loading your processed schedule…</p></section>;
>>>>>>> origin/main

  if (error) {
    return (
      <section className="student-schedule-page">
        <div className="page-heading-row">
<<<<<<< HEAD
          <div><p className="eyebrow">MY SCHEDULE</p><h1>Weekly schedule</h1></div>
=======
          <div><p className="eyebrow">MY SCHEDULE</p><h1>Processed schedule</h1></div>
>>>>>>> origin/main
          <button className="text-button" type="button" onClick={onBack}>Back to overview</button>
        </div>
        <div className="profile-error"><p>{error}</p><button className="text-button" onClick={load}>Try again</button></div>
      </section>
    );
  }

  const schedule = data.schedule;
<<<<<<< HEAD
  const statusLabel = schedule.status === 'processed' ? 'Processed schedule' : schedule.status === 'ready_for_student_review' ? 'Ready for Student Review' : 'Draft schedule';
=======
>>>>>>> origin/main
  const totalCredits = schedule.courses.reduce((sum, course) => sum + Number(course.creditHours || 0), 0);
  const selectedCourse = schedule.courses.find((course) => course.courseCode === selectedCourseCode) || schedule.courses[0];

  return (
    <section className="student-schedule-page" aria-labelledby="schedule-title">
      <div className="page-heading-row no-print">
        <div>
          <p className="eyebrow">MY SCHEDULE</p>
<<<<<<< HEAD
          <h1 id="schedule-title">{statusLabel}</h1>
=======
          <h1 id="schedule-title">My processed schedule</h1>
>>>>>>> origin/main
          <p>{data.student.fullName} · {data.student.studentId || 'Student'} · {schedule.groupNumber ? `Group ${schedule.groupNumber}` : ''}</p>
        </div>
        <div className="schedule-page-actions">
          <button type="button" onClick={printSchedule}>Download / print</button>
          <button className="text-button" type="button" onClick={onBack}>Back to overview</button>
        </div>
      </div>

      <div className="print-header">
<<<<<<< HEAD
        <h1>{data.student.fullName} — {statusLabel}</h1>
        <p>{data.student.studentId || ''} · {data.student.major || ''} · {data.student.currentSemester || ''}</p>
      </div>

      <p>{schedule.status !== "processed" ? "This draft is not final." : "Final processed schedule."}</p>
=======
        <h1>{data.student.fullName} — Processed Schedule</h1>
        <p>{data.student.studentId || ''} · {data.student.major || ''} · {data.student.currentSemester || ''}</p>
      </div>

>>>>>>> origin/main
      <section className="schedule-summary">
        <div><span>Academic term</span><strong>{schedule.term?.name || 'Processed term'}</strong></div>
        <div><span>Registered courses</span><strong>{schedule.courses.length}</strong></div>
        <div><span>Total credit hours</span><strong>{totalCredits}</strong></div>
        <div><span>Schedule group</span><strong>{schedule.groupNumber || '—'}</strong></div>
      </section>

      <section className="registered-courses-section" aria-labelledby="registered-courses-title">
        <div className="section-heading">
          <div><p className="eyebrow">COURSE REGISTRATION</p><h2 id="registered-courses-title">Registered courses</h2></div>
        </div>
        <div className="schedule-table-wrap">
          <table className="schedule-table">
            <thead><tr><th>Course</th><th>Course name</th><th>Credits</th><th>Assigned groups</th></tr></thead>
            <tbody>
              {schedule.courses.map((course) => (
                <tr key={String(course.course) + course.courseCode}>
                  <td><strong>{course.courseCode}</strong></td>
                  <td>{course.courseName}</td>
                  <td>{course.creditHours}</td>
                  <td>
                    {[course.lecture && `L ${course.lecture.groupNumber}`, course.tutorial && `T ${course.tutorial.groupNumber}`, course.lab && `Lab ${course.lab.groupNumber}`].filter(Boolean).join(' · ')}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><th colSpan="2">Total registered credit hours</th><th>{totalCredits}</th><th /></tr></tfoot>
          </table>
        </div>
      </section>

      <section className="course-details-section" aria-labelledby="course-details-title">
        <div className="section-heading">
          <div><p className="eyebrow">COURSE INFORMATION</p><h2 id="course-details-title">Course details</h2></div>
          <label className="course-picker">Select a registered course
            <select value={selectedCourse?.courseCode || ''} onChange={(event) => setSelectedCourseCode(event.target.value)}>
              {schedule.courses.map((course) => <option key={course.courseCode} value={course.courseCode}>{course.courseCode} — {course.courseName}</option>)}
            </select>
          </label>
        </div>
        {selectedCourse && (
          <article className="course-detail-card selected-course-detail">
            <div><strong>{selectedCourse.courseCode}</strong><h3>{selectedCourse.courseName}</h3><span>{selectedCourse.creditHours} credit hours</span></div>
            <div className="course-slot-list">
              {[
                ['Lecture', selectedCourse.lecture],
                ['Tutorial', selectedCourse.tutorial],
                ['Lab', selectedCourse.lab],
              ].filter(([, slot]) => slot).map(([label, slot]) => (
                <div key={label}><b>{label} {slot.groupNumber}</b><span>{slot.day} · {slot.startTime}–{slot.endTime} · {slot.room}</span></div>
              ))}
            </div>
          </article>
        )}
      </section>

      <section className="weekly-schedule-section" aria-labelledby="weekly-title">
        <div className="section-heading"><div><p className="eyebrow">WEEKLY VIEW</p><h2 id="weekly-title">Weekly schedule</h2></div></div>
        <div className="weekly-grid">
          {dayOrder.map((day) => (
            <div className="weekly-day" key={day}>
              <h3>{day}</h3>
              {slots.filter((slot) => slot.day === day).sort((a, b) => a.startTime.localeCompare(b.startTime)).map((slot, index) => (
                <article className="weekly-slot" key={`${day}-${slot.courseCode}-${slot.type}-${index}`}>
<<<<<<< HEAD
                  <strong>{slot.courseCode}</strong><span>{slot.courseName}</span>
=======
                  <strong>{slot.courseCode}</strong>
>>>>>>> origin/main
                  <span>{slot.type} · {slot.groupNumber}</span>
                  <span>{slot.startTime}–{slot.endTime}</span>
                  <span>{slot.room}</span>
                </article>
              ))}
              {!slots.some((slot) => slot.day === day) && <p className="day-off">Day off</p>}
            </div>
          ))}
        </div>
      </section>

<<<<<<< HEAD
      <p className="schedule-generated">{schedule.processedAt ? `Processed ${new Date(schedule.processedAt).toLocaleString()}` : `Draft updated ${schedule.updatedAt ? new Date(schedule.updatedAt).toLocaleString() : '—'}`}.</p>
=======
      <p className="schedule-generated">Processed {schedule.processedAt ? new Date(schedule.processedAt).toLocaleString() : '—'}.</p>
>>>>>>> origin/main
    </section>
  );
}
