import { ArrowUpRight } from 'lucide-react';
import Button from './Button.jsx';
import { displayBlockingStep, displayWorkflowStatus, statusTone } from '../utils/workflowDisplay.js';

function formatLastUpdated(value) {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString();
}

export default function StudentRegister({ students, onOpen, openingStudentId }) {
  return (
    <table className="admin-table directory-register" aria-label="Student directory">
      <thead><tr>
        <th scope="col">Student</th><th scope="col">Programme</th>
        <th scope="col">Advisor</th><th scope="col">Workflow</th><th scope="col">Account</th>
      </tr></thead>
      <tbody>
        {students.map((student) => (
          <tr key={student.id}>
            <th scope="row" className="register-identity">
              <Button variant="quiet" aria-label={`Open record for ${student.fullName}`}
                disabled={openingStudentId === student.id} id={`student-record-${student.id}`} onClick={() => onOpen(student.id)}>
                {student.fullName}<ArrowUpRight size={14} aria-hidden="true" />
              </Button>
              <span className="student-directory-subtext">{student.studentId || 'No student ID'}</span>
              <span className="student-directory-subtext">{student.email}</span>
            </th>
            <td data-label="Programme">
              {student.major || 'Undeclared'}
              <span className="student-directory-subtext">{[student.studentType, student.academicStanding, student.currentSemester && `Semester ${student.currentSemester}`].filter(Boolean).join(' · ')}</span>
            </td>
            <td data-label="Advisor">{student.assignedAdvisor?.fullName || (student.studentType === 'Advising Student' || student.role === 'advising_student' ? 'Unassigned' : 'Not applicable')}
              {student.assignedAdvisor?.email && <span className="student-directory-subtext">{student.assignedAdvisor.email}</span>}
            </td>
            <td data-label="Workflow">
              <span className={`staff-status staff-status-${statusTone(student.workflowStatus)}`}>{displayWorkflowStatus(student.workflowStatus)}</span>
              <span className="student-directory-subtext">Blocking step: {displayBlockingStep(student.blockingStep, student.workflowStatus)}</span>
              <span className="student-directory-subtext">Updated {formatLastUpdated(student.lastUpdated)}</span>
            </td>
            <td data-label="Account">{student.isActive ? 'Active' : 'Inactive'}</td>
          </tr>
        ))}
        {students.length === 0 && (
          <tr>
            <td colSpan="5" className="admin-empty">
              No students match these filters.
            </td>
          </tr>
        )}
      </tbody>
          </table>
  );
}
