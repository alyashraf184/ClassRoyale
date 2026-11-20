import DecisionDialog from '../components/DecisionDialog.jsx';
import Button from '../components/Button.jsx';
import Dropdown from '../components/Dropdown.jsx';
import { useEffect, useState } from 'react';

export default function ExtraHoursRequestPanel({ onBack, onSessionExpired }) {
  const [withdrawalTarget, setWithdrawalTarget] = useState(null);
  const [students, setStudents] = useState([]);
  const [courses, setCourses] = useState([]);
  const [requests, setRequests] = useState([]); // Track advisor's own requests
  const [selectedStudent, setSelectedStudent] = useState('');
  const [selectedTerm, setSelectedTerm] = useState('');
  const [selectedCourses, setSelectedCourses] = useState([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [termName, setTermName] = useState('');

  async function fetchRequests() {
    const response = await fetch('/api/extra-hours/staff/mine', { credentials: 'include' });
    if (response.status === 401) return onSessionExpired();
    if (!response.ok) throw new Error('Unable to load your extra-hours requests.');
    setRequests((await response.json()).requests);
  }

  useEffect(() => {
    async function loadStudents() {
      const response = await fetch('/api/extra-hours/staff/options', { credentials: 'include' });
      if (response.status === 401) return onSessionExpired();
      if (!response.ok) throw new Error('Unable to load open advising drafts.');
      setStudents((await response.json()).students);
      await fetchRequests();
    }
    loadStudents().catch((failure) => setError(failure.message));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setSelectedCourses([]);
    setSelectedTerm('');
    setTermName('');
    setCourses([]);
    if (selectedStudent) {
      async function loadOptions() {
        const response = await fetch('/api/extra-hours/staff/options/' + selectedStudent, {
          signal: controller.signal, credentials: 'include',
        });
        if (response.status === 401) return onSessionExpired();
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Unable to load draft courses.');
        if (controller.signal.aborted) return;
        setCourses(data.courses);
        setTermName(data.term.name);
        setSelectedTerm(data.term._id);
      }
      loadOptions().catch((failure) => { if (!controller.signal.aborted) setError(failure.message); });
    }
    return () => controller.abort();
  }, [selectedStudent]);

  const handleCourseToggle = (courseId) => {
    if (selectedCourses.includes(courseId)) {
      setSelectedCourses(selectedCourses.filter(id => id !== courseId));
    } else {
      setSelectedCourses([...selectedCourses, courseId]);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage('');
    setError('');
    setLoading(true);

    if (!selectedStudent || !selectedTerm || selectedCourses.length === 0) {
      setError('Please select a student, a term, and at least one course.');
      setLoading(false);
      return;
    }

    try {
      const response = await fetch('/api/extra-hours', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          studentId: selectedStudent,
          termId: selectedTerm,
          courses: selectedCourses.map(id => ({ courseId: id }))
        }),
      });

      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Failed to submit request.');

      setMessage('Extra hours request submitted successfully!');
      setSelectedCourses([]);
      setSelectedStudent('');
      await fetchRequests(); // Refresh list
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleWithdraw = async (id) => {
    try {
      const res = await fetch(`/api/extra-hours/${id}/withdraw`, {
        method: 'PATCH',
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setMessage('Request withdrawn successfully.');
      await fetchRequests();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <section className="page-content">
      {withdrawalTarget && <DecisionDialog title="Withdraw extra-hours request?"
        description={`The request for ${withdrawalTarget.student?.fullName || 'this student'} will be withdrawn from review.`}
        confirmLabel="Withdraw request" cancelLabel="Keep request" onDismiss={() => setWithdrawalTarget(null)}
        onConfirm={() => { setWithdrawalTarget(null); void handleWithdraw(withdrawalTarget._id); }} />}
      <div className="page-heading">
        <h1>Request extra credit hours</h1>
        <Button variant="quiet" onClick={onBack}>Back to Overview</Button>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      {message && <p className="form-success" role="status">{message}</p>}

      <form onSubmit={handleSubmit} className="request-form">
        <div className="form-group">
          <label htmlFor="extra-hours-student">Advising student</label>
          <Dropdown id="extra-hours-student" value={selectedStudent} onChange={(e) => setSelectedStudent(e.target.value)} required>
            <option value="">Choose a student</option>
            {students.map(s => (
              <option key={s.id} value={s.id}>{s.fullName} ({s.studentId})</option>
            ))}
          </Dropdown>
        </div>

        <div className="form-group">
          {termName && <p>Draft term: {termName}</p>}
          <p id="extra-course-label">Courses · EGP 1,000 for repeats, EGP 800 for new courses</p>
          <div className="course-checkbox-list" role="group" aria-labelledby="extra-course-label">
            {courses.map(c => (
              <label key={c._id}>
                <input type="checkbox" checked={selectedCourses.includes(c._id)} onChange={() => handleCourseToggle(c._id)} />
                {c.code} - {c.name} ({c.creditHours} credits)
              </label>
            ))}
          </div>
        </div>

        <Button type="submit" variant="primary" disabled={loading || !selectedTerm || !selectedCourses.length}>
          {loading ? 'Submitting...' : 'Submit Request'}
        </Button>
      </form>

      {/* Req 96 & 97: Advisor's Request List */}
      <div className="page-heading">
        <h2>My extra-hours requests</h2>
      </div>
      {requests.length === 0 ? <p>No requests found.</p> : (
        <div className="schedule-table-wrap"><table className="schedule-table">
          <thead>
            <tr>
              <th>Student</th>
              <th>Courses</th>
              <th>Cost</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {requests.map(req => (
              <tr key={req._id}>
                <td>{req.student?.fullName}</td>
                <td>{req.courses.length} courses ({req.totalCreditHours} hrs)</td>
                <td>{req.totalCostMinor / 100} EGP</td>
                <td><strong>{req.status}</strong></td>
                <td>
                  {req.status === 'Pending' ? (
                    <Button variant="danger-outline" compact onClick={() => setWithdrawalTarget(req)}>
                      Withdraw
                    </Button>
                  ) : (
                    <span className="record-meta">No actions available</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </section>
  );
}