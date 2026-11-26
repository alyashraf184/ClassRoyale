import ConfirmDialog from '../components/ConfirmDialog.jsx';
import { withReason } from '../utils/apiErrors.js';
import { UserX } from 'lucide-react';
import Button from '../components/Button.jsx';

import useNavigationState from '../hooks/useNavigationState.js';
import Dropdown from '../components/Dropdown.jsx';
import { useEffect, useRef, useState } from 'react';
import RecordTools from '../components/RecordTools.jsx';
import { Filter } from 'lucide-react';
import StudentSchedulePage from '../StudentSchedulePage.jsx';
import SlotChangeReviewPanel from '../advising/SlotChangeReviewPanel.jsx';
import { CreateDraftSchedulePanel } from '../advising/AdvisingStudentDetails.jsx';
import StudentAdvisorAssignment from './StudentAdvisorAssignment.jsx';
import AcademicHistoryView from '../academic/AcademicHistoryView.jsx';
import ScheduleActivityHistoryPanel from './ScheduleActivityHistoryPanel.jsx';
import StudentPreferencesPanel from '../preferences/StudentPreferencesPanel.jsx';
import MandatoryCandidatesPanel from '../academic/MandatoryCandidatesPanel.jsx';
import EligibleOtherCoursesPanel from '../academic/EligibleOtherCoursesPanel.jsx';
import LoadingState from '../components/LoadingState.jsx';
import StudentRegister from '../components/StudentRegister.jsx';
import MajorBadge from '../components/MajorBadge.jsx';
import AccountStatus from '../components/AccountStatus.jsx';

function formatLastUpdated(value) {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString();
}

export default function StudentsPage({ onSessionExpired, userRole }) {
  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState({
    studentType: '',
    advisor: '',
    major: '',
    semester: '',
    academicStanding: '',
    workflowStatus: '',
    blockingStep: '',
    accountStatus: '',
  });
  const [filterOptions, setFilterOptions] = useState({
    studentTypes: ['Normal Student', 'Advising Student'],
    advisors: [],
    majors: [],
    semesters: Array.from({ length: 10 }, (_, index) => `Semester ${index + 1}`),
    academicStandings: [],
    workflowStatuses: [],
    blockingSteps: [],
    accountStatuses: [
      { value: 'active', label: 'Active' },
      { value: 'inactive', label: 'Inactive' },
    ],
  });
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedStudent, setSelectedStudent] = useNavigationState(null);
  const [loading, setLoading] = useState(false);
  // Only the first load replaces the list; later searches keep the current results until new ones arrive.
  const [hasLoaded, setHasLoaded] = useState(false);
  const firstLoad = loading && !hasLoaded;
  const [error, setError] = useState('');
  const [historyStudentId, setHistoryStudentId] = useNavigationState(null);
  const [scheduleHistoryStudentId, setScheduleHistoryStudentId] = useNavigationState(null);
  const [showAllScheduleHistory, setShowAllScheduleHistory] = useNavigationState(false);
  const [preferencesStudentId, setPreferencesStudentId] = useNavigationState(null);
  const [candidatesStudentId, setCandidatesStudentId] = useNavigationState(null);
  const [eligibleCoursesStudentId, setEligibleCoursesStudentId] = useNavigationState(null);
  const [scheduleStudentId, setScheduleStudentId] = useNavigationState(null);
  const [draftStudentId, setDraftStudentId] = useNavigationState(null);
  const [slotRequestStudentId, setSlotRequestStudentId] = useNavigationState(null);
  const [openingStudentId, setOpeningStudentId] = useState(null);
  const [updatingAccountStudentId, setUpdatingAccountStudentId] = useState(null);
  const [deactivationTarget, setDeactivationTarget] = useState(null);
  const [accountStatusMessage, setAccountStatusMessage] = useState('');
  const latestStudentRequest = useRef(0);
  const detailHeading = useRef(null);
  const returnPosition = useRef(null);
  const selectedStudentId = selectedStudent?.id;

  useEffect(() => {
    if (selectedStudentId) {
      detailHeading.current?.focus();
    } else if (returnPosition.current) {
      const { id, scroll } = returnPosition.current;
      returnPosition.current = null;
      window.scrollTo(0, scroll);
      document.getElementById(`student-record-${id}`)?.focus({ preventScroll: true });
    }
  }, [selectedStudentId]);

  async function loadStudents() {
    const requestId = latestStudentRequest.current + 1;
    latestStudentRequest.current = requestId;
    setLoading(true);
    setError('');

    const params = new URLSearchParams();

    if (search.trim()) {
      params.set('search', search.trim());
    }

    for (const [key, value] of Object.entries(filters)) {
      if (value) params.set(key, value);
    }

    try {
      const response = await fetch(
        `/api/students?${params.toString()}`,
        {
          credentials: 'include',
        }
      );

      const result = await response.json();

      if (requestId !== latestStudentRequest.current) return;

      if (response.status === 401) {
        onSessionExpired();
        return;
      }

      if (!response.ok) {
        throw new Error(result.error || 'Unable to load students.');
      }

      setStudents(result.students);
    } catch (failure) {
      if (requestId === latestStudentRequest.current) {
        setError(withReason('The student directory could not be loaded', failure));
      }
    } finally {
      if (requestId === latestStudentRequest.current) {
        setLoading(false);
        setHasLoaded(true);
      }
    }
  }

  async function openStudent(id) {
    const position = { id, scroll: window.scrollY };
    setError('');
    setOpeningStudentId(id);

    try {
      const response = await fetch(`/api/students/${id}`, {
        credentials: 'include',
      });

      const result = await response.json();

      if (response.status === 401) {
        onSessionExpired();
        return;
      }

      if (!response.ok) {
        throw new Error(result.error || 'Unable to load student.');
      }

      returnPosition.current = position;
      setSelectedStudent(result.student);
    } catch (failure) {
      setError(withReason('The student details could not be loaded', failure));
    } finally {
      setOpeningStudentId(null);
    }
  }

  async function updateAccountStatus(student) {
    const isActive = !student.isActive;
    setError('');
    setAccountStatusMessage('');
    setUpdatingAccountStudentId(student.id);
    try {
      const response = await fetch(`/api/students/${encodeURIComponent(student.id)}/status`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive }),
      });
      const result = await response.json();

      if (response.status === 401) {
        onSessionExpired();
        return;
      }
      if (!response.ok) {
        throw new Error(result.error || `Unable to ${isActive ? 'activate' : 'deactivate'} this account.`);
      }

      setStudents((current) => current
        .filter((entry) => (
          filters.accountStatus === 'active' ? isActive
            : filters.accountStatus === 'inactive' ? !isActive
              : true
        ))
        .map((entry) => entry.id === student.id ? { ...entry, isActive: result.student.isActive } : entry));
      setSelectedStudent((current) => current?.id === student.id
        ? { ...current, isActive: result.student.isActive }
        : current);
      setAccountStatusMessage(result.message);
    } catch (statusError) {
      setError(statusError.message || 'Unable to update account status.');
    } finally {
      setUpdatingAccountStudentId(null);
    }
  }

  useEffect(() => {
    const timeout = setTimeout(() => {
      loadStudents();
    }, search.trim() ? 250 : 0);

    return () => clearTimeout(timeout);
  }, [search, filters]);

  useEffect(() => {
    let active = true;
    fetch('/api/students/filter-options', { credentials: 'include' })
      .then(async (response) => {
        const result = await response.json();
        if (response.status === 401) {
          onSessionExpired();
          return null;
        }
        if (!response.ok) {
          throw new Error(result.error || 'Unable to load filter options.');
        }
        return result;
      })
      .then((result) => {
        if (active && result) setFilterOptions(result);
      })
      .catch(() => {
        if (active) setError('Unable to load student filter options.');
      });

    return () => {
      active = false;
    };
  }, [onSessionExpired]);

  const activeFilterCount = Object.values(filters).filter(Boolean).length;
  const updateFilter = (key, value) => {
    setFilters((current) => ({ ...current, [key]: value }));
  };

  if (slotRequestStudentId && userRole === 'coordinator') {
    return <SlotChangeReviewPanel studentId={slotRequestStudentId} onBack={() => { setSlotRequestStudentId(null); void loadStudents(); }} onSessionExpired={onSessionExpired} />;
  }

  if (draftStudentId && userRole === 'coordinator') {
    return (
      <CreateDraftSchedulePanel
        studentId={draftStudentId}
        onBack={() => setDraftStudentId(null)}
        onSessionExpired={onSessionExpired}
        onCreated={() => { void loadStudents(); }}
      />
    );
  }

  if (scheduleStudentId) {
    return (
      <StudentSchedulePage
        studentId={scheduleStudentId}
        onBack={() => setScheduleStudentId(null)}
        onSessionExpired={onSessionExpired}
      />
    );
  }

  if (candidatesStudentId && userRole === 'coordinator') {
    return (
      <section className="student-directory">
        <MandatoryCandidatesPanel
          studentId={candidatesStudentId}
          backLabel="Back to student directory"
          onBack={() => setCandidatesStudentId(null)}
          onSessionExpired={onSessionExpired}
        />
      </section>
    );
  }

  if (eligibleCoursesStudentId && userRole === 'coordinator') {
    return (
      <section className="student-directory">
        <EligibleOtherCoursesPanel
          studentId={eligibleCoursesStudentId}
          backLabel="Back to student directory"
          onBack={() => setEligibleCoursesStudentId(null)}
          onSessionExpired={onSessionExpired}
        />
      </section>
    );
  }

  if (preferencesStudentId && userRole === 'coordinator') {
    return (
      <section className="student-directory">
        <StudentPreferencesPanel
          studentId={preferencesStudentId}
          backLabel="Back to student directory"
          onBack={() => setPreferencesStudentId(null)}
          onSessionExpired={onSessionExpired}
        />
      </section>
    );
  }

  if (historyStudentId && userRole === 'coordinator') {
    return (
      <section className="student-directory">
        <AcademicHistoryView
          endpoint={`/api/academic-history/students/${encodeURIComponent(historyStudentId)}`}
          backLabel="Back to student directory"
          onBack={() => setHistoryStudentId(null)}
          onSessionExpired={onSessionExpired}
        />
      </section>
    );
  }

  if (scheduleHistoryStudentId || showAllScheduleHistory) {
    return (
      <ScheduleActivityHistoryPanel
        studentId={scheduleHistoryStudentId}
        onBack={() => {
          setScheduleHistoryStudentId(null);
          setShowAllScheduleHistory(false);
        }}
        onSessionExpired={onSessionExpired}
      />
    );
  }

  function chooseAccountAction(student) {
    if (student.isActive) setDeactivationTarget(student);
    else void updateAccountStatus(student);
  }

  const deactivationDialog = deactivationTarget && (
    <ConfirmDialog icon={UserX} eyebrow="Deactivate account"
      title={`Deactivate ${deactivationTarget.fullName}'s account?`}
      details={[['Student', deactivationTarget.fullName], ['GUC email', deactivationTarget.email]]}
      effects={[
        ['lost', 'They can no longer sign in.'],
        ['kept', 'Their academic records, schedules and audit history.'],
        ['note', 'You can reactivate the account at any time.'],
      ]}
      confirmLabel="Deactivate account" cancelLabel="Keep account active"
      onDismiss={() => setDeactivationTarget(null)}
      onConfirm={() => { setDeactivationTarget(null); void updateAccountStatus(deactivationTarget); }} />
  );

  if (selectedStudent) {
    const isAdvisingStudent = selectedStudent.role === 'advising_student';
    const canAdvise = userRole === 'coordinator' && isAdvisingStudent;
    const scheduleLinks = [['Weekly schedule', () => setScheduleStudentId(selectedStudent.id)]];
    if (isAdvisingStudent) scheduleLinks.push(['Schedule activity history', () => setScheduleHistoryStudentId(selectedStudent.id)]);
    const groups = [['Schedule tools', scheduleLinks]];
    if (canAdvise) {
      scheduleLinks.push(
        ['Slot-change requests', () => setSlotRequestStudentId(selectedStudent.id)],
        ['Scheduling preferences', () => setPreferencesStudentId(selectedStudent.id)],
        ['Mandatory-course candidates', () => setCandidatesStudentId(selectedStudent.id)],
        ['Other eligible courses', () => setEligibleCoursesStudentId(selectedStudent.id)],
      );
      groups.push(['Academic record', [['Academic history', () => setHistoryStudentId(selectedStudent.id)]]]);
    }
    return (
      <section className="student-directory">
        {deactivationDialog}
        <div className="admin-panel-heading">
          <div>
            <h2 ref={detailHeading} tabIndex={-1}>{selectedStudent.fullName}</h2>
            <p>{selectedStudent.studentType || 'Student'} profile</p>
          </div>
          <Button variant="quiet" type="button" onClick={() => setSelectedStudent(null)}>
            Back to student directory
          </Button>
        </div>

        {error && <p className="form-error" role="alert">{error}</p>}
        {accountStatusMessage && <p className="profile-status" role="status">{accountStatusMessage}</p>}

        <RecordTools groups={groups} />
        {canAdvise && <Button variant="primary" onClick={() => setDraftStudentId(selectedStudent.id)}>Create open draft schedule</Button>}
        <section className="student-directory-detail" aria-label={`${selectedStudent.fullName} profile`}>
          <dl className="profile-grid">
            <div><dt>Full name</dt><dd>{selectedStudent.fullName}</dd></div>
            <div><dt>GUC email</dt><dd>{selectedStudent.email}</dd></div>
            <div><dt>Student ID</dt><dd>{selectedStudent.studentId || '-'}</dd></div>
            <div><dt>Student type</dt><dd>{selectedStudent.studentType || '-'}</dd></div>
            <div><dt>Major</dt><dd><MajorBadge major={selectedStudent.major} fallback="-" /></dd></div>
            <div><dt>Current semester</dt><dd>{selectedStudent.currentSemester || '-'}</dd></div>
            <div><dt>Academic standing</dt><dd>{selectedStudent.academicStanding || '-'}</dd></div>
            {selectedStudent.role === 'advising_student' && (
              <>
                <div>
                  <dt>Advising reason</dt>
                  <dd>{selectedStudent.advisingReasons?.length
                    ? selectedStudent.advisingReasons.map((reason) => reason.label).join('; ')
                    : 'Not recorded'}</dd>
                </div>
                <div>
                  <dt>Credit-hour allowance</dt>
                  <dd>{selectedStudent.creditHourAllowance?.allowedHours == null
                    ? selectedStudent.creditHourAllowance?.standardHours == null
                      ? 'Not available for this semester'
                      : `Standard ${selectedStudent.creditHourAllowance.standardHours} hours; GPA unavailable`
                    : `${selectedStudent.creditHourAllowance.allowedHours} hours (standard ${selectedStudent.creditHourAllowance.standardHours}${selectedStudent.creditHourAllowance.isProbation
                      ? '; probation, no increase permitted'
                      : ''})`}</dd>
                </div>
                <div>
                  <dt>Bachelor project eligibility</dt>
                  <dd>{selectedStudent.bachelorProjectEligibility?.eligible == null
                    ? selectedStudent.bachelorProjectEligibility?.reason || 'Not available'
                    : `${selectedStudent.bachelorProjectEligibility.eligible ? 'Eligible' : 'Not eligible'}: ${selectedStudent.bachelorProjectEligibility.reason}`}</dd>
                </div>
                <div>
                  <dt>Advisor name</dt>
                  <dd>{selectedStudent.assignedAdvisor?.fullName || 'Not assigned'}</dd>
                </div>
                {selectedStudent.assignedAdvisor && (
                  <div>
                    <dt>Advisor GUC email</dt>
                    <dd>
                      <a href={`mailto:${selectedStudent.assignedAdvisor.email}`}>
                        {selectedStudent.assignedAdvisor.email}
                      </a>
                    </dd>
                  </div>
                )}
              </>
            )}
            <div><dt>Schedule status</dt><dd>{selectedStudent.workflowStatus || '-'}</dd></div>
            <div><dt>Blocking step</dt><dd>{selectedStudent.blockingStep || '-'}</dd></div>
            <div><dt>Last updated</dt><dd>{formatLastUpdated(selectedStudent.lastUpdated)}</dd></div>
            <div><dt>Account status</dt><dd><AccountStatus active={selectedStudent.isActive} /></dd></div>
          </dl>

          {userRole === 'administrator' && (
            <Button
              type="button"
              variant={selectedStudent.isActive ? 'danger-outline' : 'secondary'}
              onClick={() => chooseAccountAction(selectedStudent)}
              disabled={updatingAccountStudentId === selectedStudent.id}
            >
              {updatingAccountStudentId === selectedStudent.id
                ? 'Updating…'
                : selectedStudent.isActive ? 'Deactivate account' : 'Activate account'}
            </Button>
          )}

          {userRole === 'coordinator' && selectedStudent.role === 'advising_student' && (
            <StudentAdvisorAssignment
              key={selectedStudent.id}
              student={selectedStudent}
              onSessionExpired={onSessionExpired}
              onAssigned={(result) => {
                setSelectedStudent((current) => current?.id === selectedStudent.id
                  ? {
                      ...current,
                      assignedAdvisor: result.assignedAdvisor,
                      advisorAssignmentVersion: result.advisorAssignmentVersion,
                      lastUpdated: result.lastUpdated ?? current.lastUpdated,
                    }
                  : current);
                setStudents((current) => current.map((student) => (
                  student.id === selectedStudent.id
                    ? { ...student, assignedAdvisor: result.assignedAdvisor, lastUpdated: result.lastUpdated ?? student.lastUpdated }
                    : student
                )));
              }}
            />
          )}


        </section>
      </section>
    );
  }

  return (
    <section className="student-directory">
      <div className="admin-panel-heading">
        <h2>Student directory</h2>
        <Button
          type="button"
          onClick={() => setShowAllScheduleHistory(true)}
        >
          Schedule activity history
        </Button>
      </div>

      <div className="student-directory-filters">
        <input
          aria-label="Search students"
          type="search"
          placeholder="Search by name, email or student ID"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />

        <Button
          type="button"
          aria-label={`Filters${activeFilterCount > 0 ? `, ${activeFilterCount} active` : ''}`}
          aria-expanded={filtersOpen}
          aria-controls="student-directory-filter-menu"
          onClick={() => setFiltersOpen((open) => !open)}
        >
          <Filter size={17} aria-hidden="true" />
          Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
        </Button>
      </div>

      {filtersOpen && (
        <div
          className="student-directory-filter-menu"
          id="student-directory-filter-menu"
          role="group"
          aria-label="Filter students"
        >
          <label>
            Student type
            <Dropdown value={filters.studentType} onChange={(event) => updateFilter('studentType', event.target.value)}>
              <option value="">All student types</option>
              {filterOptions.studentTypes.map((value) => <option key={value} value={value}>{value}</option>)}
            </Dropdown>
          </label>
          <label>
            Assigned Advisor
            <Dropdown value={filters.advisor} onChange={(event) => updateFilter('advisor', event.target.value)}>
              <option value="">All advisors</option>
              {filterOptions.advisors.map((advisor) => <option key={advisor.id} value={advisor.id}>{advisor.fullName}</option>)}
            </Dropdown>
          </label>
          <label>
            Major
            <Dropdown value={filters.major} onChange={(event) => updateFilter('major', event.target.value)}>
              <option value="">All majors</option>
              {filterOptions.majors.map((value) => <option key={value} value={value}>{value}</option>)}
            </Dropdown>
          </label>
          <label>
            Current semester
            <Dropdown value={filters.semester} onChange={(event) => updateFilter('semester', event.target.value)}>
              <option value="">All semesters</option>
              {filterOptions.semesters.map((value) => <option key={value} value={value}>{value}</option>)}
            </Dropdown>
          </label>
          <label>
            Academic standing
            <Dropdown value={filters.academicStanding} onChange={(event) => updateFilter('academicStanding', event.target.value)}>
              <option value="">All standings</option>
              {filterOptions.academicStandings.map((value) => <option key={value} value={value}>{value}</option>)}
            </Dropdown>
          </label>
          <label>
            Workflow status
            <Dropdown value={filters.workflowStatus} onChange={(event) => updateFilter('workflowStatus', event.target.value)}>
              <option value="">All workflow statuses</option>
              {filterOptions.workflowStatuses.map((value) => <option key={value} value={value}>{value}</option>)}
            </Dropdown>
          </label>
          <label>
            Blocking step
            <Dropdown value={filters.blockingStep} onChange={(event) => updateFilter('blockingStep', event.target.value)}>
              <option value="">All blocking steps</option>
              {filterOptions.blockingSteps.map((value) => <option key={value} value={value}>{value}</option>)}
            </Dropdown>
          </label>
          <label>
            Account status
            <Dropdown value={filters.accountStatus} onChange={(event) => updateFilter('accountStatus', event.target.value)}>
              <option value="">All accounts</option>
              {filterOptions.accountStatuses.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            </Dropdown>
          </label>
          {activeFilterCount > 0 && (
            <Button
              variant="quiet"
              type="button"
              onClick={() => setFilters({
                studentType: '',
                advisor: '',
                major: '',
                semester: '',
                academicStanding: '',
                workflowStatus: '',
                blockingStep: '',
                accountStatus: '',
              })}
            >
              Clear filters
            </Button>
          )}
        </div>
      )}

      {error && <p className="form-error" role="alert">{error}</p>}
      {accountStatusMessage && <p className="profile-status" role="status">{accountStatusMessage}</p>}

      {firstLoad ? (
        <LoadingState label="Loading students" />
      ) : (
        <StudentRegister students={students} openingStudentId={openingStudentId} onOpen={openStudent} />
      )}
    </section>
  );
}
