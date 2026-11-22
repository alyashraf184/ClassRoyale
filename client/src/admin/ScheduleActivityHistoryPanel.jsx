import Button from '../components/Button.jsx';

import { useEffect, useState } from 'react';

export default function ScheduleActivityHistoryPanel({
  studentId = null,
  onBack,
  onSessionExpired,
}) {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();

    async function loadHistory() {
      try {
        setLoading(true);
        setError('');

        const url = studentId
          ? `/api/schedule-activity-history/students/${encodeURIComponent(studentId)}`
          : '/api/schedule-activity-history';

        const response = await fetch(url, {
          credentials: 'include',
          signal: controller.signal,
        });

        if (response.status === 401) {
          onSessionExpired();
          return;
        }

        const result = await response.json();

        if (!response.ok) {
          throw new Error(result.error || 'Unable to load history.');
        }

        if (!controller.signal.aborted) {
          setHistory(result.history || []);
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err.message);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    loadHistory();

    return () => controller.abort();
  }, [studentId, onSessionExpired]);

  function formatDate(value) {
    if (!value) return '-';

    const date = new Date(value);

    return Number.isNaN(date.getTime())
      ? '-'
      : date.toLocaleString();
  }

  return (
    <section className="student-directory">
      <div className="admin-panel-heading">
        <div>
          <h2>Schedule Activity History</h2>
          <p>
            {studentId
              ? 'Processing and reopening history for this student.'
              : 'Processing and reopening history for all advising students.'}
          </p>
        </div>

        <Button
          type="button"
          variant="quiet"
          onClick={onBack}
        >
          Back
        </Button>
      </div>

      {loading && <p data-loading-placeholder role="status">Loading history...</p>}

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      {!loading && !error && history.length === 0 && (
        <p>No schedule activity has been recorded yet.</p>
      )}

      {!loading && !error && history.length > 0 && (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Student ID</th>
                <th>Action</th>
                <th>Version</th>
                <th>Staff Name</th>
                <th>GUC Email</th>
                <th>Role</th>
                <th>Date & Time</th>
                <th>Reopening Reason</th>
              </tr>
            </thead>

            <tbody>
              {history.map((item) => (
                <tr key={item._id}>
                  <td>{item.studentId || '-'}</td>
                  <td>{item.action}</td>
                  <td>{item.scheduleVersion}</td>
                  <td>{item.staffName}</td>
                  <td>{item.staffEmail}</td>
                  <td>{item.staffRole}</td>
                  <td>{formatDate(item.createdAt)}</td>
                  <td>{item.reason || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
