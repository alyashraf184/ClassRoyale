import { useEffect, useMemo, useState } from 'react';

function formatDate(value) {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString();
}

export default function WorkflowDashboardPage({ onSessionExpired }) {
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCompleted, setShowCompleted] = useState(true);

  useEffect(() => {
    let active = true;
    async function loadDashboard() {
      try {
        const response = await fetch('/api/workflow-dashboard', { credentials: 'include' });
        const result = await response.json();
        if (response.status === 401) {
          onSessionExpired();
          return;
        }
        if (!response.ok) throw new Error(result.error || 'Unable to load dashboard.');
        if (active) setStudents(result.students);
      } catch {
        if (active) setError('Unable to load the pending-work dashboard.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadDashboard();
    return () => { active = false; };
  }, [onSessionExpired]);

  const groups = useMemo(() => {
    const grouped = new Map();
    for (const student of students) {
      const type = student.studentType || 'Unclassified';
      if (!grouped.has(type)) grouped.set(type, new Map());
      const requestGroups = grouped.get(type);
      for (const request of student.requests) {
        if (!showCompleted && !request.awaitingAction) continue;
        const requestType = request.type || 'Workflow';
        const advisor = student.advisor?.fullName || 'No advisor assigned';
        if (!requestGroups.has(requestType)) requestGroups.set(requestType, new Map());
        const advisorGroups = requestGroups.get(requestType);
        if (!advisorGroups.has(advisor)) advisorGroups.set(advisor, []);
        advisorGroups.get(advisor).push({ ...student, request });
      }
    }
    return grouped;
  }, [showCompleted, students]);

  return (
    <section className="workflow-dashboard" aria-labelledby="workflow-dashboard-title">
      <div className="admin-panel-heading">
        <div>
          <p className="eyebrow">PENDING WORK</p>
          <h2 id="workflow-dashboard-title">Workflow dashboard</h2>
        </div>
        <label className="workflow-dashboard-toggle">
          <input type="checkbox" checked={showCompleted} onChange={(event) => setShowCompleted(event.target.checked)} />
          Include completed work
        </label>
      </div>
      <p className="workflow-dashboard-intro">System-derived workflow status, blocking step, and requests awaiting action for every student.</p>
      {loading && <p className="profile-status" role="status">Loading workflow dashboard…</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {!loading && !error && groups.size === 0 && <p className="admin-empty">No workflow items match this view.</p>}
      {[...groups.entries()].map(([studentType, requestGroups]) => (
        <section className="workflow-dashboard-type" key={studentType}>
          <h3>{studentType}</h3>
          {[...requestGroups.entries()].map(([requestType, advisorGroups]) => (
            <section className="workflow-dashboard-request" key={requestType}>
              <h4>{requestType}</h4>
              {[...advisorGroups.entries()].map(([advisor, entries]) => (
                <div className="workflow-dashboard-advisor" key={advisor}>
                  <h5>Advisor: {advisor}</h5>
                  <div className="admin-table-wrap">
                    <table className="admin-table workflow-dashboard-table">
                      <thead><tr><th>Student</th><th>Status</th><th>Blocking step</th><th>Request</th><th>Updated</th></tr></thead>
                      <tbody>{entries.map((entry) => (
                        <tr key={`${entry.id}-${entry.request.type}-${entry.request.updatedAt}`}>
                          <th scope="row">{entry.fullName}<span className="student-directory-subtext">{entry.studentId || entry.email}</span></th>
                          <td>{entry.workflowStatus || '-'}</td>
                          <td>{entry.blockingStep || 'Complete'}</td>
                          <td><span className={entry.request.awaitingAction ? 'workflow-request-pending' : ''}>{entry.request.status}</span></td>
                          <td>{formatDate(entry.lastUpdated)}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                </div>
              ))}
            </section>
          ))}
        </section>
      ))}
    </section>
  );
}
