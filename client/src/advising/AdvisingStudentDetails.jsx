<<<<<<< HEAD
import StudentSchedulePage from '../StudentSchedulePage.jsx';
=======
>>>>>>> origin/main
import { useEffect, useRef, useState } from 'react';
import AcademicHistoryView from '../academic/AcademicHistoryView.jsx';
import StudentPreferencesPanel from '../preferences/StudentPreferencesPanel.jsx';
import MandatoryCandidatesPanel from '../academic/MandatoryCandidatesPanel.jsx';

function dateLabel(value) {
  return value ? new Date(value).toLocaleString() : 'Not available';
}

function slotLabel(slot) {
  if (!slot || !Object.values(slot).some(Boolean)) return 'Not recorded';
  return [slot.groupNumber && `Group ${slot.groupNumber}`, slot.day, [slot.startTime, slot.endTime].filter(Boolean).join('–'), slot.room].filter(Boolean).join(' · ');
}

export default function AdvisingStudentDetails({ studentId, onBack, onSessionExpired }) {
  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const heading = useRef(null);
<<<<<<< HEAD
  const [showSchedule, setShowSchedule] = useState(false);
=======
>>>>>>> origin/main
  const [showHistory, setShowHistory] = useState(false);
  const [showPreferences, setShowPreferences] = useState(false);
  const [showCandidates, setShowCandidates] = useState(false);

  useEffect(() => { heading.current?.focus(); }, [studentId]);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError('');
      try {
        const response = await fetch(`/api/advising-students/${encodeURIComponent(studentId)}`, { credentials: 'include', signal: controller.signal });
        if (response.status === 401) { onSessionExpired(); return; }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Unable to load advising details.');
        if (!controller.signal.aborted) setStudent(result.student);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [studentId, refresh]);

<<<<<<< HEAD
  if (showSchedule) return <StudentSchedulePage studentId={studentId} onBack={() => setShowSchedule(false)} onSessionExpired={onSessionExpired} />;
=======
>>>>>>> origin/main
  if (showHistory) return <AcademicHistoryView endpoint={`/api/academic-history/students/${encodeURIComponent(studentId)}`} backLabel="Back to advising details" onBack={() => setShowHistory(false)} onSessionExpired={onSessionExpired} />;
  if (showPreferences) return <StudentPreferencesPanel studentId={studentId} backLabel="Back to advising details" onBack={() => setShowPreferences(false)} onSessionExpired={onSessionExpired} />;
  if (showCandidates) return <MandatoryCandidatesPanel studentId={studentId} backLabel="Back to advising details" onBack={() => setShowCandidates(false)} onSessionExpired={onSessionExpired} />;

  const schedule = student?.processedSchedule;
  return (
    <section className="advising-students-page" aria-labelledby="advising-detail-title">
      <div className="advising-directory-heading">
        <div>
          <p className="eyebrow">ADVISING DETAILS</p>
          <h1 id="advising-detail-title" tabIndex={-1} ref={heading}>{student?.fullName || 'Advising student'}</h1>
        </div>
        <div className="advising-directory-actions">
<<<<<<< HEAD
          <button type="button" onClick={() => setShowSchedule(true)}>View weekly schedule</button>
=======
>>>>>>> origin/main
          <button className="text-button" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh details</button>
          <button className="text-button" type="button" onClick={() => setShowHistory(true)}>View academic history</button>
          <button className="text-button" type="button" onClick={() => setShowPreferences(true)}>View scheduling preferences</button>
          <button className="text-button" type="button" onClick={() => setShowCandidates(true)}>View mandatory-course candidates</button>
          <button className="text-button" type="button" onClick={onBack}>Back to results</button>
        </div>
      </div>
      {loading ? <p role="status">Loading advising details…</p> : error ? <div role="alert" className="advising-directory-error">
        <p>{error}</p><button className="text-button" type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</button>
      </div> : student && <>
        <section className="advising-detail-section" aria-labelledby="advising-academic-heading">
          <h2 id="advising-academic-heading">Student information</h2>
          <dl className="profile-grid">
            {[
              ['Full name', student.fullName], ['GUC email', student.email], ['Student ID', student.studentId],
              ['Major', student.major], ['Current semester', student.currentSemester], ['Academic standing', student.academicStanding],
            ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || 'Not provided'}</dd></div>)}
          </dl>
        </section>
        <section className="advising-detail-section" aria-labelledby="advising-workflow-heading">
          <h2 id="advising-workflow-heading">Advising information</h2>
          <dl className="profile-grid">
            <div><dt>Assigned advisor</dt><dd>{student.assignedAdvisor?.fullName || 'Not assigned'}</dd></div>
            <div><dt>Advisor GUC email</dt><dd>{student.assignedAdvisor?.email || 'Not assigned'}</dd></div>
            <div><dt>Advising reason</dt><dd>{student.advisingReasons?.length ? student.advisingReasons.map((reason) => reason.label).join('; ') : 'Not recorded'}</dd></div>
            <div><dt>Workflow status</dt><dd>{student.workflowStatus || 'Not available'}</dd></div>
            <div><dt>Blocking step</dt><dd>{student.blockingStep || 'None recorded'}</dd></div>
            <div><dt>Last updated</dt><dd>{dateLabel(student.lastUpdated)}</dd></div>
          </dl>
        </section>
        <section className="advising-detail-section" aria-labelledby="advising-processed-heading">
          <h2 id="advising-processed-heading">Last processed schedule</h2>
          {schedule ? <>
            <p>Processed: {dateLabel(schedule.processedAt)}{schedule.term ? ` · ${schedule.term.name || [schedule.term.season, schedule.term.year].filter(Boolean).join(' ')}` : ''}{schedule.groupNumber ? ` · Group ${schedule.groupNumber}` : ''}</p>
            {schedule.courses.length ? <div className="advising-directory-table-wrap" role="region" aria-label="Processed schedule courses" tabIndex={0}>
              <table className="advising-directory-table">
                <caption className="advising-directory-caption">Last processed schedule courses and slots</caption>
                <thead><tr>{['Course code', 'Course name', 'Credit hours', 'Lecture', 'Tutorial', 'Lab'].map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
                <tbody>{schedule.courses.map((course, index) => <tr key={`${course.courseCode}-${index}`}>
                  <th scope="row">{course.courseCode || 'Not provided'}</th><td>{course.courseName || 'Not provided'}</td><td>{course.creditHours ?? 'Not recorded'}</td>
                  <td>{slotLabel(course.lecture)}</td><td>{slotLabel(course.tutorial)}</td><td>{slotLabel(course.lab)}</td>
                </tr>)}</tbody>
              </table>
            </div> : <p>No courses are recorded in this processed schedule.</p>}
          </> : <p>No processed schedule is available yet.</p>}
        </section>
      </>}
    </section>
  );
}
