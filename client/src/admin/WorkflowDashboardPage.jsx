import { useEffect, useMemo, useState } from 'react';
import LoadingState from '../components/LoadingState.jsx';
import { displayBlockingStep, displayWorkflowStatus } from '../utils/workflowDisplay.js';

function formatDate(value) {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString();
}

function statusTone(value) {
  const status = String(value || '').toLowerCase();
  if (status.includes('processed') || status.includes('completed') || status.includes('assigned')) return 'positive';
  if (status.includes('pending') || status.includes('review') || status.includes('approval')) return 'attention';
  if (status.includes('change') || status.includes('reopen') || status.includes('swap')) return 'info';
  if (status.includes('not started') || status.includes('draft')) return 'neutral';
  return 'default';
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

  const dashboardCounts = useMemo(() => {
    const requests = students.flatMap((student) => student.requests);
    return {
      students: new Set(students.map((student) => student.id)).size,
      awaiting: requests.filter((request) => request.awaitingAction).length,
      completed: requests.filter((request) => !request.awaitingAction).length,
    };
  }, [students]);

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
      <div className="staff-metrics" aria-label="Workflow summary">
        <div><span>Students in view</span><strong>{dashboardCounts.students}</strong></div>
        <div className="staff-metric-attention"><span>Awaiting action</span><strong>{dashboardCounts.awaiting}</strong></div>
        <div><span>Completed items</span><strong>{dashboardCounts.completed}</strong></div>
      </div>
      {loading && <LoadingState label="Loading workflow dashboard" />}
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
                          <td><span className={`staff-status staff-status-${statusTone(entry.workflowStatus)}`}>{displayWorkflowStatus(entry.workflowStatus)}</span></td>
                          <td><span className={entry.blockingStep && !['Processed', 'Done', 'Not Started'].includes(entry.workflowStatus) ? 'staff-blocker' : 'staff-status staff-status-positive'}>{displayBlockingStep(entry.blockingStep, entry.workflowStatus)}</span></td>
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
