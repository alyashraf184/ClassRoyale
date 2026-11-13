const SLOT_LABELS = { winter: 'Winter', spring: 'Spring', summer: 'Summer' };

function formatDate(value) {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not recorded' : date.toLocaleString();
}

function statusLabel(status) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

// A read-only snapshot of a submitted/accepted/rejected-back-to-draft plan, shared by the
// Advisor's "my submitted plans" list (requirement 110) and the Coordinator's detail and
// decision view (requirements 110, 113). The editable draft-building view lives separately
// in GraduationPlanPanel.jsx (requirements 103-107) since it needs the live eligibility table.
export default function GraduationPlanDetail({ plan }) {
  return (
    <>
      <dl className="mandatory-removal-detail-grid">
        <div><dt>Student</dt><dd>{plan.student.fullName}</dd></div>
        <div><dt>Student ID</dt><dd>{plan.student.studentId || 'Not provided'}</dd></div>
        <div><dt>Advisor</dt><dd>{plan.advisor.fullName}</dd></div>
        <div><dt>Advisor GUC email</dt><dd>{plan.advisor.email}</dd></div>
        <div><dt>Status</dt><dd><span className="staff-status staff-status-info">{statusLabel(plan.status)}</span></dd></div>
        <div><dt>Submitted</dt><dd>{formatDate(plan.submittedAt)}</dd></div>
        {plan.acceptedAt && <div><dt>Accepted</dt><dd>{formatDate(plan.acceptedAt)}</dd></div>}
        {plan.lastDecision && <>
          <div><dt>Decided by</dt><dd>{plan.lastDecision.decidedByName}</dd></div>
          <div><dt>Decision date</dt><dd>{formatDate(plan.lastDecision.decidedAt)}</dd></div>
          <div className="mandatory-removal-detail-wide"><dt>Coordinator response</dt><dd>{plan.lastDecision.responseNote}</dd></div>
        </>}
      </dl>
      <div className="advising-directory-table-wrap" role="region" aria-label="Assigned courses" tabIndex={0}>
        <table className="advising-directory-table">
          <caption className="advising-directory-caption">Assigned courses</caption>
          <thead><tr>{['Course code', 'Course name', 'Credit hours', 'Term'].map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>
            {plan.assignments.map((assignment) => (
              <tr key={assignment.courseCode}>
                <th scope="row">{assignment.courseCode}</th>
                <td>{assignment.courseName}</td>
                <td>{assignment.creditHours}</td>
                <td>{SLOT_LABELS[assignment.termSlot] ?? assignment.termSlot}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
