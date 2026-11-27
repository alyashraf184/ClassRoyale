import { ArrowUpRight } from 'lucide-react';
import { displayBlockingStep } from '../utils/workflowDisplay.js';
import { StandingBadge, StatusBadge } from './StatusBadge.jsx';
import { semesterLabel } from '../utils/semester.js';
import MajorBadge from './MajorBadge.jsx';
import AccountStatus from './AccountStatus.jsx';

function formatLastUpdated(value) {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString();
}

export default function StudentRegister({ students, onOpen, openingStudentId }) {
  if (students.length === 0) {
    return <p className="admin-empty" role="status">No students match these filters.</p>;
  }

  return (
    <ul className="directory-register" aria-label="Student directory" role="list">
      {students.map((student) => {
        const recordId = `student-record-${student.id}`;
        const programme = [student.studentType, semesterLabel(student.currentSemester)].filter(Boolean).join(' · ');
        const isAdvisingStudent = student.studentType === 'Advising Student' || student.role === 'advising_student';

        return (
          <li key={student.id}>
            <button className="student-record-card" type="button" id={recordId}
              aria-label={`Open record for ${student.fullName}`}
              aria-describedby={`${recordId}-identity ${recordId}-details`}
              aria-disabled={Boolean(openingStudentId) || undefined}
              aria-busy={openingStudentId === student.id || undefined}
              onClick={() => { if (!openingStudentId) onOpen(student.id); }}>
              <span className="student-record-identity">
                <strong>{student.fullName}</strong>
                <span id={`${recordId}-identity`}>
                  <span className="student-directory-subtext">{student.studentId || 'No student ID'}</span>
                  <span className="student-directory-subtext">{student.email}</span>
                </span>
              </span>
              <span className="student-record-fields" id={`${recordId}-details`}>
                <span>
                  <span className="student-record-label">Programme</span>
                  <MajorBadge major={student.major} fallback="Undeclared" />
                  {student.academicStanding && <StandingBadge standing={student.academicStanding} />}
                  {programme && <span className="student-directory-subtext">{programme}</span>}
                </span>
                <span>
                  <span className="student-record-label">Advisor</span>
                  {student.assignedAdvisor?.fullName || (isAdvisingStudent ? 'Unassigned' : 'Not applicable')}
                  {student.assignedAdvisor?.email && <span className="student-directory-subtext">{student.assignedAdvisor.email}</span>}
                </span>
                <span>
                  <span className="student-record-label">Workflow</span>
                  <StatusBadge status={student.workflowStatus} />
                  <span className="student-directory-subtext">Blocking step: {displayBlockingStep(student.blockingStep, student.workflowStatus)}</span>
                  <span className="student-directory-subtext">Updated {formatLastUpdated(student.lastUpdated)}</span>
                </span>
                <span>
                  <span className="student-record-label">Account</span>
                  <AccountStatus active={student.isActive} />
                </span>
              </span>
              <ArrowUpRight className="student-record-arrow" size={17} aria-hidden="true" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
