
import useNavigationState from '../hooks/useNavigationState.js';
import StudentSchedulePage from '../StudentSchedulePage.jsx';
import LoadingState from '../components/LoadingState.jsx';
import { useEffect, useRef, useState } from 'react';
import AcademicHistoryView from '../academic/AcademicHistoryView.jsx';
import StudentPreferencesPanel from '../preferences/StudentPreferencesPanel.jsx';
import MandatoryCandidatesPanel from '../academic/MandatoryCandidatesPanel.jsx';
import EligibleOtherCoursesPanel from '../academic/EligibleOtherCoursesPanel.jsx';
import ExitExamRequestPanel from '../academic/ExitExamRequestPanel.jsx';
import GraduationPlanPanel from '../academic/GraduationPlanPanel.jsx';
import SlotChangeReviewPanel from './SlotChangeReviewPanel.jsx';

function dateLabel(value) {
  return value ? new Date(value).toLocaleString() : 'Not available';
}

function slotLabel(slot) {
  if (!slot || !Object.values(slot).some(Boolean)) return 'Not recorded';
  return `Group ${slot.groupNumber} · ${(slot.meetings?.length ? slot.meetings : [slot]).map((m) => `${m.day} ${m.startTime}–${m.endTime} · ${m.room}`).join('; ')}`;
}

function allowanceLabel(allowance) {
  if (!allowance || allowance.standardHours == null) return 'Not available for this semester';
  if (allowance.allowedHours == null) return `Standard ${allowance.standardHours} hours; GPA unavailable`;
  return `${allowance.allowedHours} hours${allowance.isProbation
    ? ` (standard ${allowance.standardHours}; probation, no increase permitted)`
    : ` (standard ${allowance.standardHours})`}`;
}

function eligibilityLabel(eligibility) {
  if (!eligibility || eligibility.eligible == null) return eligibility?.reason || 'Not available';
  return `${eligibility.eligible ? 'Eligible' : 'Not eligible'}: ${eligibility.reason}`;
}

// Requirement 62: Create an open draft schedule.
export function CreateDraftSchedulePanel({ studentId, onBack, onSessionExpired, onCreated }) {
  const [terms, setTerms] = useState([]);
  const [selectedTerm, setSelectedTerm] = useState('');
  const [preferences, setPreferences] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingPreferences, setLoadingPreferences] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    const controller = new AbortController();

    async function loadTerms() {
      try {
        const response = await fetch(
          `/api/scheduling-preferences/students/${encodeURIComponent(studentId)}/terms`,
          { credentials: 'include', signal: controller.signal }
        );

        if (response.status === 401) {
          onSessionExpired();
          return;
        }

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || 'Unable to load terms.');
        }

        if (!controller.signal.aborted) {
          setTerms(data.terms || []);
        }
      } catch (failure) {
        if (!controller.signal.aborted) {
          setError(failure.message);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    loadTerms();
    return () => controller.abort();
  }, [studentId, onSessionExpired]);

  useEffect(() => {
    if (!selectedTerm) {
      setPreferences(null);
      return;
    }

    const controller = new AbortController();

    async function loadPreferences() {
      setLoadingPreferences(true);
      setError('');
      setPreferences(null);

      try {
        const response = await fetch(
          `/api/scheduling-preferences/students/${encodeURIComponent(studentId)}/terms/${encodeURIComponent(selectedTerm)}`,
          { credentials: 'include', signal: controller.signal }
        );

        if (response.status === 401) {
          onSessionExpired();
          return;
        }

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || 'Unable to load preferences.');
        }

        if (!controller.signal.aborted) {
          setPreferences(data.preferences || null);
        }
      } catch (failure) {
        if (!controller.signal.aborted) {
          setError(failure.message);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingPreferences(false);
        }
      }
    }

    loadPreferences();
    return () => controller.abort();
  }, [studentId, selectedTerm, onSessionExpired]);

  async function createDraft() {
    if (!selectedTerm || saving || loadingPreferences) return;

    setSaving(true);
    setError('');
    setMessage('');

    try {
      const response = await fetch(
        `/api/student-schedule/students/${encodeURIComponent(studentId)}/draft`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ termId: selectedTerm })
        }
      );

      if (response.status === 401) {
        onSessionExpired();
        return;
      }

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Unable to create draft schedule.');
      }

      setMessage('Open draft schedule created successfully.');
      onCreated();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  }

  const displayValue = (value) => {
    if (value === null || value === undefined || value === '') return '';
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
  };

  return (
    <section className="advising-students-page">
      <div className="advising-directory-heading">
        <div>
          <p className="eyebrow">REQUIREMENT 62</p>
          <h1>Create Open Draft Schedule</h1>
          <p>Select a term and review any submitted student preferences.</p>
        </div>
        <button type="button" className="text-button" onClick={onBack}>
          Back to advising details
        </button>
      </div>

      {loading ? (
        <LoadingState label="Loading available terms" />
      ) : (
        <section className="advising-detail-section">
          <h2>Select Term</h2>

          <label htmlFor="draft-term">Academic term</label>
          <select
            id="draft-term"
            value={selectedTerm}
            onChange={(event) => {
              setSelectedTerm(event.target.value);
              setMessage('');
              setError('');
            }}
          >
            <option value="">Select a term</option>
            {terms.map((term) => (
              <option key={term.id} value={term.id}>
                {term.name}
                {term.hasPreferences ? ' — Preferences submitted' : ' — No preferences'}
              </option>
            ))}
          </select>

          {!terms.length && (
            <p>No available academic terms were found.</p>
          )}

          {selectedTerm && (
            <section className="advising-detail-section">
              <h2>Student Scheduling Preferences</h2>

              {loadingPreferences ? (
                <LoadingState label="Loading student preferences" />
              ) : preferences ? (
                <>
                  <p>Submitted preferences are shown for reference only.</p>

                  {preferences.items?.length ? (
                    <ol>
                      {preferences.items.map((item, index) => (
                        <li key={index}>
                          {Object.entries(item)
                            .filter(([key]) => key !== '_id')
                            .map(([key, value]) => `${key}: ${displayValue(value)}`)
                            .join(' · ')}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p>No ranked preferences submitted.</p>
                  )}

                  {preferences.note && (
                    <p><strong>Student note:</strong> {preferences.note}</p>
                  )}
                </>
              ) : (
                !error && (
                  <p>
                    No scheduling preferences were submitted.
                    You can still create the draft schedule.
                  </p>
                )
              )}
            </section>
          )}

          {error && <p role="alert">{error}</p>}
          {message && <p role="status">{message}</p>}

          <div className="advising-directory-actions">
            <button
              type="button"
              disabled={!selectedTerm || loadingPreferences || saving || Boolean(message)}
              onClick={createDraft}
            >
              {saving ? 'Creating draft...' : 'Create Open Draft Schedule'}
            </button>
          </div>
        </section>
      )}
    </section>
  );
}

export default function AdvisingStudentDetails({ studentId, onBack, onSessionExpired }) {
  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const heading = useRef(null);
  const [showSchedule, setShowSchedule] = useNavigationState(false);
  const [showHistory, setShowHistory] = useNavigationState(false);
  const [showPreferences, setShowPreferences] = useNavigationState(false);
  const [showCandidates, setShowCandidates] = useNavigationState(false);
  const [showEligibleCourses, setShowEligibleCourses] = useNavigationState(false);
  const [showSlotRequests, setShowSlotRequests] = useNavigationState(false);
  const [showExitExam, setShowExitExam] = useNavigationState(false);
  const [showGraduationPlan, setShowGraduationPlan] = useNavigationState(false);
  const [showCreateDraft, setShowCreateDraft] = useNavigationState(false);

  useEffect(() => { heading.current?.focus(); }, [studentId]);

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      setLoading(true);
      setError('');

      try {
        const response = await fetch(
          `/api/advising-students/${encodeURIComponent(studentId)}`,
          { credentials: 'include', signal: controller.signal }
        );

        if (response.status === 401) {
          onSessionExpired();
          return;
        }

        const result = await response.json();

        if (!response.ok) {
          throw new Error(result.error || 'Unable to load advising details.');
        }

        if (!controller.signal.aborted) setStudent(result.student);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    load();
    return () => controller.abort();
  }, [studentId, refresh, onSessionExpired]);

  if (showCreateDraft) {
    return (
      <CreateDraftSchedulePanel
        studentId={studentId}
        onBack={() => setShowCreateDraft(false)}
        onSessionExpired={onSessionExpired}
        onCreated={() => setRefresh((value) => value + 1)}
      />
    );
  }

  if (showSchedule) return <StudentSchedulePage studentId={studentId} onBack={() => setShowSchedule(false)} onSessionExpired={onSessionExpired} />;
  if (showSlotRequests) return <SlotChangeReviewPanel studentId={studentId} onBack={() => { setShowSlotRequests(false); setRefresh((value) => value + 1); }} onSessionExpired={onSessionExpired} />;
  if (showHistory) return <AcademicHistoryView endpoint={`/api/academic-history/students/${encodeURIComponent(studentId)}`} backLabel="Back to advising details" onBack={() => setShowHistory(false)} onSessionExpired={onSessionExpired} />;
  if (showPreferences) return <StudentPreferencesPanel studentId={studentId} backLabel="Back to advising details" onBack={() => setShowPreferences(false)} onSessionExpired={onSessionExpired} />;
  if (showCandidates) return <MandatoryCandidatesPanel studentId={studentId} backLabel="Back to advising details" onBack={() => setShowCandidates(false)} onSessionExpired={onSessionExpired} canRequestRemoval />;
  if (showEligibleCourses) return <EligibleOtherCoursesPanel studentId={studentId} backLabel="Back to advising details" onBack={() => setShowEligibleCourses(false)} onSessionExpired={onSessionExpired} />;
  if (showExitExam) return <ExitExamRequestPanel studentId={studentId} backLabel="Back to advising details" onBack={() => setShowExitExam(false)} onSessionExpired={onSessionExpired} />;
  if (showGraduationPlan) return <GraduationPlanPanel studentId={studentId} backLabel="Back to advising details" onBack={() => setShowGraduationPlan(false)} onSessionExpired={onSessionExpired} />;

  const schedule = student?.processedSchedule;

  return (
    <section className="advising-students-page" aria-labelledby="advising-detail-title">
      <div className="advising-directory-heading">
        <div>
          <p className="eyebrow">ADVISING DETAILS</p>
          <h1 id="advising-detail-title" tabIndex={-1} ref={heading}>
            {student?.fullName || 'Advising student'}
          </h1>
        </div>

        <div className="advising-directory-actions">
          <button type="button" onClick={() => setShowCreateDraft(true)}>
            Create Open Draft Schedule
          </button>
          <button type="button" onClick={() => setShowSchedule(true)}>View weekly schedule</button>
          <button className="text-button" type="button" onClick={() => setShowSlotRequests(true)}>Review slot-change requests</button>
          <button className="text-button" type="button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh details</button>
          <button className="text-button" type="button" onClick={() => setShowHistory(true)}>View academic history</button>
          <button className="text-button" type="button" onClick={() => setShowPreferences(true)}>View scheduling preferences</button>
          <button className="text-button" type="button" onClick={() => setShowCandidates(true)}>View mandatory-course candidates</button>
          <button className="text-button" type="button" onClick={() => setShowEligibleCourses(true)}>View other eligible courses</button>
          <button className="text-button" type="button" onClick={() => setShowExitExam(true)}>Request exit exam</button>
          <button className="text-button" type="button" onClick={() => setShowGraduationPlan(true)}>Graduation plan</button>
          <button className="text-button" type="button" onClick={onBack}>Back to results</button>
        </div>
      </div>

      {loading ? <LoadingState label="Loading advising details" /> : error ? (
        <div role="alert" className="advising-directory-error">
          <p>{error}</p>
          <button className="text-button" type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</button>
        </div>
      ) : student && (
        <>
          <section className="advising-detail-section" aria-labelledby="advising-academic-heading">
            <h2 id="advising-academic-heading">Student information</h2>
            <dl className="profile-grid">
              {[
                ['Full name', student.fullName], ['GUC email', student.email], ['Student ID', student.studentId],
                ['Major', student.major], ['Current semester', student.currentSemester], ['Academic standing', student.academicStanding],
              ].map(([label, value]) => (
                <div key={label}><dt>{label}</dt><dd>{value || 'Not provided'}</dd></div>
              ))}
            </dl>
          </section>

          <section className="advising-detail-section" aria-labelledby="advising-workflow-heading">
            <h2 id="advising-workflow-heading">Advising information</h2>
            <dl className="profile-grid">
              <div><dt>Assigned advisor</dt><dd>{student.assignedAdvisor?.fullName || 'Not assigned'}</dd></div>
              <div><dt>Advisor GUC email</dt><dd>{student.assignedAdvisor?.email || 'Not assigned'}</dd></div>
              <div><dt>Advising reason</dt><dd>{student.advisingReasons?.length ? student.advisingReasons.map((reason) => reason.label).join('; ') : 'Not recorded'}</dd></div>
              <div><dt>Credit-hour allowance</dt><dd>{allowanceLabel(student.creditHourAllowance)}</dd></div>
              <div><dt>Schedule status</dt><dd>{student.workflowStatus || 'Not available'}</dd></div>
              <div><dt>Bachelor project eligibility</dt><dd>{eligibilityLabel(student.bachelorProjectEligibility)}</dd></div>
              <div><dt>Blocking step</dt><dd>{student.blockingStep || 'None recorded'}</dd></div>
              <div><dt>Last updated</dt><dd>{dateLabel(student.lastUpdated)}</dd></div>
            </dl>
          </section>

          <section className="advising-detail-section" aria-labelledby="advising-processed-heading">
            <h2 id="advising-processed-heading">Last processed schedule</h2>

            {schedule ? (
              <>
                <p>
                  Processed: {dateLabel(schedule.processedAt)}
                  {schedule.term ? ` · ${schedule.term.name || [schedule.term.season, schedule.term.year].filter(Boolean).join(' ')}` : ''}
                  {schedule.groupNumber ? ` · Group ${schedule.groupNumber}` : ''}
                </p>

                {schedule.courses.length ? (
                  <div className="advising-directory-table-wrap" role="region" aria-label="Processed schedule courses" tabIndex={0}>
                    <table className="advising-directory-table">
                      <caption className="advising-directory-caption">Last processed schedule courses and slots</caption>
                      <thead>
                        <tr>
                          {['Course code', 'Course name', 'Credit hours', 'Lecture', 'Tutorial', 'Lab'].map((label) => (
                            <th scope="col" key={label}>{label}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {schedule.courses.map((course, index) => (
                          <tr key={`${course.courseCode}-${index}`}>
                            <th scope="row">{course.courseCode || 'Not provided'}</th>
                            <td>{course.courseName || 'Not provided'}</td>
                            <td>{course.creditHours ?? 'Not recorded'}</td>
                            <td>{slotLabel(course.lecture)}</td>
                            <td>{slotLabel(course.tutorial)}</td>
                            <td>{slotLabel(course.lab)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p>No courses are recorded in this processed schedule.</p>
                )}
              </>
            ) : (
              <p>No processed schedule is available yet.</p>
            )}
          </section>
        </>
      )}
    </section>
  );
}
