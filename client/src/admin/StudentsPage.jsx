import StudentSchedulePage from '../StudentSchedulePage.jsx';
import { useEffect, useState } from 'react';
import StudentAdvisorAssignment from './StudentAdvisorAssignment.jsx';
import AcademicHistoryView from '../academic/AcademicHistoryView.jsx';
import StudentPreferencesPanel from '../preferences/StudentPreferencesPanel.jsx';
import MandatoryCandidatesPanel from '../academic/MandatoryCandidatesPanel.jsx';

<<<<<<< HEAD
<<<<<<< Updated upstream
export default function StudentsPage({ onSessionExpired }) {
=======
export default function StudentsPage({ onSessionExpired, userRole }) {
  const [scheduleStudentId, setScheduleStudentId] = useState(null);
>>>>>>> Stashed changes
=======
export default function StudentsPage({ onSessionExpired, userRole }) {
>>>>>>> origin/main
  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState('');
  const [studentType, setStudentType] = useState('');
  const [semester, setSemester] = useState('');
  const [accountStatus, setAccountStatus] = useState('');
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [historyStudentId, setHistoryStudentId] = useState(null);
  const [preferencesStudentId, setPreferencesStudentId] = useState(null);
  const [candidatesStudentId, setCandidatesStudentId] = useState(null);

  async function loadStudents() {
    setLoading(true);
    setError('');

    const params = new URLSearchParams();

    if (search.trim()) {
      params.set('search', search.trim());
    }

    if (studentType) {
      params.set('studentType', studentType);
    }

    if (semester) {
      params.set('semester', semester);
    }

    if (accountStatus) {
      params.set('accountStatus', accountStatus);
    }

    try {
      const response = await fetch(
        `/api/students?${params.toString()}`,
        {
          credentials: 'include',
        }
      );

      const result = await response.json();

      if (response.status === 401) {
        onSessionExpired();
        return;
      }

      if (!response.ok) {
        throw new Error(result.error || 'Unable to load students.');
      }

      setStudents(result.students);
    } catch {
      setError('Unable to load the student directory.');
    } finally {
      setLoading(false);
    }
  }

  async function openStudent(id) {
    setError('');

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

      setSelectedStudent(result.student);
    } catch {
      setError('Unable to load student details.');
    }
  }

  useEffect(() => {
    loadStudents();
  }, []);

<<<<<<< HEAD
<<<<<<< Updated upstream
=======
  if (scheduleStudentId) return <StudentSchedulePage studentId={scheduleStudentId} onBack={() => setScheduleStudentId(null)} onSessionExpired={onSessionExpired} />;

=======
>>>>>>> origin/main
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
<<<<<<< HEAD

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

>>>>>>> Stashed changes
  return (
    <section>
      <h2>Student Directory</h2>
=======
>>>>>>> origin/main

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

  return (
    <section className="student-directory">
      <div className="admin-panel-heading"><h2>Student directory</h2></div>

      <div className="student-directory-filters">
        <input
          aria-label="Search students"
          type="text"
          placeholder="Search by name, email or student ID"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />

        <select
          aria-label="Student type"
          value={studentType}
          onChange={(event) => setStudentType(event.target.value)}
        >
          <option value="">All student types</option>
          <option value="Normal Student">Normal Student</option>
          <option value="Advising Student">Advising Student</option>
        </select>

        <select
          aria-label="Semester"
          value={semester}
          onChange={(event) => setSemester(event.target.value)}
        >
          <option value="">All semesters</option>
          <option value="Semester 5">Semester 5</option>
        </select>

        <select
          aria-label="Account status"
          value={accountStatus}
          onChange={(event) => setAccountStatus(event.target.value)}
        >
          <option value="">All accounts</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>

        <button className="submit-button" type="button" onClick={loadStudents}>
          Search
        </button>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}

      {loading ? (
        <p className="profile-status" role="status">Loading students…</p>
      ) : (
        <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Student ID</th>
              <th>Email</th>
              <th>Type</th>
              <th>Major</th>
              <th>Semester</th>
              <th>Advisor</th>
              <th>Status</th>
              <th>Account</th>
              <th><span className="visually-hidden">Actions</span></th>
            </tr>
          </thead>

          <tbody>
            {students.map((student) => (
              <tr key={student.id}>
                <td>{student.fullName}</td>
                <td>{student.studentId || '-'}</td>
                <td>{student.email}</td>
                <td>{student.studentType || '-'}</td>
                <td>{student.major || '-'}</td>
                <td>{student.currentSemester || '-'}</td>
                <td>{student.assignedAdvisor?.fullName || 'Not assigned'}</td>
                <td>{student.workflowStatus || '-'}</td>
                <td>{student.isActive ? 'Active' : 'Inactive'}</td>
                <td>
                  <button
                    className="table-action"
                    type="button"
                    onClick={() => openStudent(student.id)}
                  >
                    View
                  </button>
                  <button type="button" onClick={() => setScheduleStudentId(student.id)}>Weekly schedule</button>
                </td>
              </tr>
            ))}
            {students.length === 0 && <tr><td colSpan="10" className="admin-empty">No students match these filters.</td></tr>}
          </tbody>
        </table>
        </div>
      )}

      {selectedStudent && (
        <section className="student-directory-detail">
          <h3>{selectedStudent.fullName}</h3>

          <p>Student ID: {selectedStudent.studentId || '-'}</p>
          <p>Email: {selectedStudent.email}</p>
          <p>Type: {selectedStudent.studentType || '-'}</p>
          <p>Major: {selectedStudent.major || '-'}</p>
          <p>Semester: {selectedStudent.currentSemester || '-'}</p>
          <p>Academic standing: {selectedStudent.academicStanding || '-'}</p>
          <p>
            Advisor:{' '}
            {selectedStudent.assignedAdvisor
              ? selectedStudent.assignedAdvisor.fullName
              : 'Not assigned'}
          </p>
          <p>Workflow status: {selectedStudent.workflowStatus || '-'}</p>
          <p>Blocking step: {selectedStudent.blockingStep || '-'}</p>
          <p>
            Account: {selectedStudent.isActive ? 'Active' : 'Inactive'}
          </p>

          {userRole === 'coordinator' && selectedStudent.role === 'advising_student' && (
            <StudentAdvisorAssignment key={selectedStudent.id} student={selectedStudent} onSessionExpired={onSessionExpired}
              onAssigned={(result) => {
                setSelectedStudent((current) => current?.id === selectedStudent.id ? { ...current, assignedAdvisor: result.assignedAdvisor, advisorAssignmentVersion: result.advisorAssignmentVersion, lastUpdated: result.lastUpdated ?? current.lastUpdated } : current);
                setStudents((current) => current.map((student) => student.id === selectedStudent.id ? { ...student, assignedAdvisor: result.assignedAdvisor, lastUpdated: result.lastUpdated ?? student.lastUpdated } : student));
              }} />
          )}

          {userRole === 'coordinator' && selectedStudent.role === 'advising_student' && (
            <button
              className="admin-secondary-button"
              type="button"
              onClick={() => setHistoryStudentId(selectedStudent.id)}
            >
              View academic history
            </button>
          )}

          {userRole === 'coordinator' && selectedStudent.role === 'advising_student' && (
            <button
              className="admin-secondary-button"
              type="button"
              onClick={() => setPreferencesStudentId(selectedStudent.id)}
            >
              View scheduling preferences
            </button>
          )}

          {userRole === 'coordinator' && selectedStudent.role === 'advising_student' && (
            <button
              className="admin-secondary-button"
              type="button"
              onClick={() => setCandidatesStudentId(selectedStudent.id)}
            >
              View mandatory-course candidates
            </button>
          )}

          <button
            className="admin-secondary-button"
            type="button"
            onClick={() => setSelectedStudent(null)}
          >
            Close
          </button>
        </section>
      )}
    </section>
  );
}
