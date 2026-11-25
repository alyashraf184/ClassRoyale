import RecordTools from '../components/RecordTools.jsx';
import Button from '../components/Button.jsx';

import useNavigationState from '../hooks/useNavigationState.js';
import StudentSchedulePage from '../StudentSchedulePage.jsx';
import LoadingState from '../components/LoadingState.jsx';
import { useEffect, useRef, useState } from 'react';
import AcademicHistoryView from '../academic/AcademicHistoryView.jsx';
import StudentPreferencesPanel from '../preferences/StudentPreferencesPanel.jsx';
import RankedPreferences from '../preferences/RankedPreferences.jsx';
import Dropdown from '../components/Dropdown.jsx';
import MandatoryCandidatesPanel from '../academic/MandatoryCandidatesPanel.jsx';
import EligibleOtherCoursesPanel from '../academic/EligibleOtherCoursesPanel.jsx';
import ExitExamRequestPanel from '../academic/ExitExamRequestPanel.jsx';
import GraduationPlanPanel from '../academic/GraduationPlanPanel.jsx';
import SlotChangeReviewPanel from './SlotChangeReviewPanel.jsx';
import MajorBadge from '../components/MajorBadge.jsx';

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
  const [preferencesLoadFailed, setPreferencesLoadFailed] = useState(false);
  const [preferencesRefresh, setPreferencesRefresh] = useState(0);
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
      setPreferencesLoadFailed(false);
      return;
    }

    const controller = new AbortController();

    async function loadPreferences() {
      setLoadingPreferences(true);
      setError('');
      setPreferences(null);
      setPreferencesLoadFailed(false);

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
          setPreferencesLoadFailed(true);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingPreferences(false);
        }
      }
    }

    loadPreferences();
    return () => controller.abort();
  }, [studentId, selectedTerm, onSessionExpired, preferencesRefresh]);

  async function createDraft() {
    if (!selectedTerm || saving || loadingPreferences || preferencesLoadFailed) return;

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

  return (
    <section className="advising-students-page">
      <div className="advising-directory-heading">
        <div>
          <h1>Create Open Draft Schedule</h1>
          <p className="advising-directory-intro">Select a term to review the student’s preferences before creating a draft.</p>
        </div>
        <Button type="button" variant="quiet" onClick={onBack}>
          Back to advising details
        </Button>
      </div>

      {loading ? (
        <LoadingState label="Loading available terms" />
      ) : (
        <div className="advising-detail-section draft-setup">
          <div className="advising-search-field draft-term-field">
            <label htmlFor="draft-term">Academic term</label>
            <Dropdown
              id="draft-term"
              value={selectedTerm}
              disabled={saving || terms.length === 0}
              onChange={(event) => {
                setSelectedTerm(event.target.value);
                setMessage('');
                setError('');
              }}
            >
              <option value="">Select a term</option>
              {terms.map((term) => (
                <option key={term.id} value={term.id}>
                  {term.name}{term.hasPreferences ? ' — Preferences submitted' : ' — No preferences'}
                </option>
              ))}
            </Dropdown>
          </div>

          {!terms.length && (
            <p>No available academic terms were found.</p>
          )}

          {selectedTerm && (
            <section>
              <h2>Student Scheduling Preferences</h2>

              {loadingPreferences ? (
                <LoadingState label="Loading student preferences" />
              ) : preferences?.items?.length ? (
                <RankedPreferences items={preferences.items} />
              ) : preferences ? (
                <p>No ranked preferences submitted.</p>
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

          {selectedTerm && preferences?.note && (
            <section>
              <h2>Student’s note</h2>
              <p className="preferences-note-text">{preferences.note}</p>
            </section>
          )}

          {error && <p className="advising-directory-error" role="alert">{error}</p>}
          {preferencesLoadFailed && (
            <Button
              variant="quiet"
              type="button"
              disabled={loadingPreferences || saving}
              onClick={() => setPreferencesRefresh((value) => value + 1)}
            >
              Retry loading preferences
            </Button>
          )}
          {message && <p className="admin-notice" role="status">{message}</p>}

          <div className="advising-directory-actions">
            <Button
              variant="primary"
              type="button"
              disabled={!selectedTerm || loadingPreferences || preferencesLoadFailed || saving || Boolean(message)}
              onClick={createDraft}
            >
              {saving ? 'Creating draft...' : 'Create Open Draft Schedule'}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

export default function AdvisingStudentDetails({ studentId, userId, onBack, onSessionExpired }) {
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
          <h1 id="advising-detail-title" tabIndex={-1} ref={heading}>
            {student?.fullName || 'Advising student'}
          </h1>
        </div>

        <div className="advising-directory-actions">
          {student?.assignedAdvisor?.id === userId && (
            <Button variant="primary" type="button" onClick={() => setShowCreateDraft(true)}>
              Create open draft schedule
            </Button>
          )}
          <Button variant="quiet" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh details</Button>
          <Button variant="quiet" type="button" onClick={onBack}>Back to results</Button>
        </div>
      </div>

      {loading ? <LoadingState label="Loading advising details" /> : error ? (
        <div role="alert" className="advising-directory-error">
          <p>{error}</p>
          <Button type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</Button>
        </div>
      ) : student && (
        <>
          {student.assignedAdvisor?.id !== userId && (
            <p className="advising-directory-intro">
              Only this student’s assigned Advisor or a Coordinator can create an open draft schedule.
            </p>
          )}
          <RecordTools groups={[
            ['Schedule tools', [
              ['Weekly schedule', () => setShowSchedule(true)],
              ['Slot-change requests', () => setShowSlotRequests(true)],
              ['Scheduling preferences', () => setShowPreferences(true)],
              ['Mandatory-course candidates', () => setShowCandidates(true)],
              ['Other eligible courses', () => setShowEligibleCourses(true)],
            ]],
            ['Academic record', [
              ['Academic history', () => setShowHistory(true)],
              ['Request exit exam', () => setShowExitExam(true)],
              ['Graduation plan', () => setShowGraduationPlan(true)],
            ]],
          ]} />
          <section className="advising-detail-section" aria-labelledby="advising-academic-heading">
            <h2 id="advising-academic-heading">Student information</h2>
            <dl className="profile-grid">
              {[
                ['Full name', student.fullName], ['GUC email', student.email], ['Student ID', student.studentId],
                ['Major', student.major && <MajorBadge major={student.major} />], ['Current semester', student.currentSemester], ['Academic standing', student.academicStanding],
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
