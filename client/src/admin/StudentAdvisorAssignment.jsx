import Button from '../components/Button.jsx';
import Dropdown from '../components/Dropdown.jsx';
import { useEffect, useState } from 'react';
import LoadingState from '../components/LoadingState.jsx';

export default function StudentAdvisorAssignment({ student, onAssigned, onSessionExpired }) {
  const [advisors, setAdvisors] = useState([]);
  const [history, setHistory] = useState([]);
  const [advisorId, setAdvisorId] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [refresh, setRefresh] = useState(0);
  const isCurrentAdvisor = Boolean(advisorId && advisorId === student.assignedAdvisor?.id);

  async function api(url, options = {}) {
    const response = await fetch(url, { credentials: 'include', ...options });
    if (response.status === 401) { onSessionExpired(); throw new Error('Your session expired.'); }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'The request could not be completed.');
    return result;
  }

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    Promise.all([
      api('/api/advisors', { signal: controller.signal }),
      api(`/api/students/${student.id}/advisor-history`, { signal: controller.signal }),
      api(`/api/students/${student.id}`, { signal: controller.signal }),
    ]).then(([advisorResult, historyResult, studentResult]) => {
      if (controller.signal.aborted) return;
      setAdvisors(advisorResult.advisors.filter((advisor) => advisor.isActive));
      setHistory(historyResult.history);
      onAssigned(studentResult.student);
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(failure.message);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [student.id, refresh]);

  async function assign(event) {
    event.preventDefault();
    if (!advisorId || saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await api(`/api/students/${student.id}/advisor`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ advisorId, expectedAdvisorId: student.assignedAdvisor?.id ?? null, expectedAssignmentVersion: student.advisorAssignmentVersion }),
      });
      onAssigned(result);
      setNotice(result.message);
      setAdvisorId('');
      setRefresh((value) => value + 1);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="student-advisor-assignment" aria-labelledby="student-advisor-heading">
      <h4 id="student-advisor-heading">Advisor assignment</h4>
      <p>Current advisor: {student.assignedAdvisor ? `${student.assignedAdvisor.fullName} · ${student.assignedAdvisor.email}` : 'Not assigned'}</p>
      {error && <p className="form-error" role="alert">{error}{' '}
        <Button variant="quiet" type="button" disabled={saving} onClick={() => setRefresh((value) => value + 1)}>Reload student details</Button>
      </p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      {loading ? <LoadingState label="Loading advisors and assignment history" /> : (
        <>
          <form className="admin-form advisor-form" onSubmit={assign}>
            <div className="admin-field">
              <label htmlFor="student-assigned-advisor">Choose an advisor</label>
              <Dropdown id="student-assigned-advisor" value={advisorId} disabled={saving} required onChange={(event) => setAdvisorId(event.target.value)}>
                <option value="">Select an active advisor</option>
                {advisors.map((advisor) => <option key={advisor.id} value={advisor.id}>{advisor.fullName} — {advisor.email}</option>)}
              </Dropdown>
            </div>
            {!advisors.length && <p className="admin-empty">No active advisors are available. Add an advisor in the Advisors tab first.</p>}
            {isCurrentAdvisor && <p role="status">This advisor is already assigned. You can confirm the current assignment or choose another advisor to reassign the student.</p>}
            <p className="admin-empty">Changing the advisor preserves the student's schedule, requests, plans and previous advisor history.</p>
            <div className="admin-form-actions">
              <Button variant="primary" type="submit" aria-busy={saving} disabled={saving || !advisorId}>
                {saving ? 'Saving…' : isCurrentAdvisor ? 'Confirm current advisor' : student.assignedAdvisor ? 'Reassign advisor' : 'Assign advisor'}
              </Button>
            </div>
          </form>
          <h4>Assignment history</h4>
          {history.length ? <div className="admin-table-wrap"><table className="admin-table">
            <thead><tr><th>Previous advisor</th><th>Assigned advisor</th><th>Coordinator</th><th>Date</th></tr></thead>
            <tbody>{history.map((entry) => <tr key={entry._id}>
              <td>{entry.previousAdvisor?.id ? `${entry.previousAdvisor.fullName || 'Unavailable advisor'} · ${entry.previousAdvisor.email || entry.previousAdvisor.id}` : 'Not assigned'}</td>
              <td>{entry.assignedAdvisor.fullName} · {entry.assignedAdvisor.email}</td>
              <td>{entry.performedBy.fullName} · {entry.performedBy.email}</td>
              <td>{new Date(entry.performedAt).toLocaleString()}</td>
            </tr>)}</tbody>
          </table></div> : <p className="admin-empty">No assignment changes have been recorded yet.</p>}
        </>
      )}
    </section>
  );
}
