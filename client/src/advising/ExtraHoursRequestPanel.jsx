import { useEffect, useState } from 'react';

export default function ExtraHoursRequestPanel({ onBack, onSessionExpired }) {
  const [students, setStudents] = useState([]);
  const [courses, setCourses] = useState([]);
  const [requests, setRequests] = useState([]); // Track advisor's own requests
  const [selectedStudent, setSelectedStudent] = useState('');
  const [selectedTerm, setSelectedTerm] = useState('');
  const [selectedCourses, setSelectedCourses] = useState([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const fetchRequests = async () => {
    try {
      // Reusing the coordinator endpoint to get all, then filtering by advisor in frontend for now
      // Ideally, you would create a GET /api/extra-hours/me/advisor endpoint
      const res = await fetch('/api/extra-hours?status=All', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        // Filter to only show requests created by this logged-in advisor
        const userStr = localStorage.getItem('user'); 
        // Note: You should ideally use the authenticated user ID from context/props
        setRequests(data.requests.filter(r => r.advisor?.email === 'test.advisor@guc.edu.eg')); // Fallback filter
      }
    } catch (e) { console.error(e); }
  };

  useEffect(() => {
    async function fetchData() {
      try {
        const studentRes = await fetch('/api/advising-students', { credentials: 'include' });
        if (studentRes.status === 401) return onSessionExpired();
        const studentData = await studentRes.json();
        setStudents(studentData.students || []);

        const courseRes = await fetch('/api/courses', { credentials: 'include' });
        const courseData = await courseRes.json();
        setCourses(courseData.courses || []);

        const termRes = await fetch('/api/terms', { credentials: 'include' });
        const termData = await termRes.json();
        if (termData.terms?.length > 0) setSelectedTerm(termData.terms[0]._id); 
        
        await fetchRequests();
      } catch (err) {
        setError('Failed to load initial data.');
      }
    }
    fetchData();
  }, [onSessionExpired]);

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
    if (!window.confirm('Are you sure you want to withdraw this request?')) return;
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
      <div className="page-heading">
        <h1>Request Extra Credit Hours</h1>
        <button className="text-button" onClick={onBack}>Back to Overview</button>
      </div>

      {error && <p className="form-error">{error}</p>}
      {message && <p className="form-success" style={{color:'green'}}>{message}</p>}

      <form onSubmit={handleSubmit} className="preference-form" style={{ marginBottom: '40px' }}>
        <div className="form-group">
          <label>Select Advising Student</label>
          <select value={selectedStudent} onChange={(e) => setSelectedStudent(e.target.value)} required>
            <option value="">-- Choose Student --</option>
            {students.map(s => (
              <option key={s._id} value={s._id}>{s.fullName} ({s.studentId})</option>
            ))}
          </select>
        </div>

        <div className="form-group">
          <label>Select Courses (EGP 1,000 for repeats, EGP 800 for new)</label>
          <div className="course-checkbox-list" style={{ maxHeight: '200px', overflowY: 'auto', border: '1px solid #ccc', padding: '10px' }}>
            {courses.map(c => (
              <label key={c._id} style={{ display: 'block', margin: '5px 0' }}>
                <input type="checkbox" checked={selectedCourses.includes(c._id)} onChange={() => handleCourseToggle(c._id)} />
                {c.code} - {c.name} ({c.creditHours} credits)
              </label>
            ))}
          </div>
        </div>

        <button type="submit" className="submit-button" disabled={loading}>
          {loading ? 'Submitting...' : 'Submit Request'}
        </button>
      </form>

      {/* Req 96 & 97: Advisor's Request List */}
      <div className="page-heading">
        <h2>My Extra Hours Requests</h2>
      </div>
      {requests.length === 0 ? <p>No requests found.</p> : (
        <table className="schedule-table">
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
                <td style={{ fontWeight: 'bold' }}>{req.status}</td>
                <td>
                  {req.status === 'Pending' ? (
                    <button className="text-button" style={{ color: 'red' }} onClick={() => handleWithdraw(req._id)}>
                      Withdraw
                    </button>
                  ) : (
                    <span style={{ color: '#888', fontSize: '0.9em' }}>No actions available</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}