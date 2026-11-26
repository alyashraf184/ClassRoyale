import ConfirmDialog, { useConfirm } from '../components/ConfirmDialog.jsx';
import { responseErrorMessage } from '../utils/apiErrors.js';
import { Send } from 'lucide-react';
import Button from '../components/Button.jsx';
import Dropdown from '../components/Dropdown.jsx';
import { useEffect, useState } from 'react';

export default function ExtraHoursRequestPanel({ onBack, onSessionExpired }) {
  const [withdrawalTarget, setWithdrawalTarget] = useState(null);
  const [students, setStudents] = useState([]);
  const [courses, setCourses] = useState([]);
  const [requests, setRequests] = useState([]);
  const [selectedStudent, setSelectedStudent] = useState('');
  const [selectedTerm, setSelectedTerm] = useState('');
  const [selectedCourses, setSelectedCourses] = useState([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [termName, setTermName] = useState('');
  const [confirmDialog, askConfirm] = useConfirm();

  async function fetchRequests() {
    const response = await fetch('/api/extra-hours/staff/mine', { credentials: 'include' });
    if (response.status === 401) return onSessionExpired();
    if (!response.ok) throw new Error('Unable to load requests.');
    setRequests((await response.json()).requests);
  }

  useEffect(() => {
    async function loadStudents() {
      const response = await fetch('/api/extra-hours/staff/options', { credentials: 'include' });
      if (response.status === 401) return onSessionExpired();
      if (!response.ok) throw new Error('Unable to load advising students.');
      const data = await response.json();
      setStudents(data.students || []);
      await fetchRequests();
    }
    loadStudents().catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setSelectedCourses([]); setSelectedTerm(''); setTermName(''); setCourses([]); setError(''); 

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
      loadOptions().catch((e) => { if (!controller.signal.aborted) setError(e.message); });
    }
    return () => controller.abort();
  }, [selectedStudent]);

  const handleCourseToggle = (courseId) => {
    setSelectedCourses(prev => prev.includes(courseId) ? prev.filter(id => id !== courseId) : [...prev, courseId]);
  };

  const requestSubmit = (e) => {
    e.preventDefault();
    if (!selectedStudent || !selectedTerm) { setError('Please select a student and a term.'); return; }
    const student = students.find((item) => item.id === selectedStudent);
    const chosen = courses.filter((course) => selectedCourses.includes(course._id));
    const hours = chosen.reduce((sum, course) => sum + Number(course.creditHours || 0), 0);
    askConfirm({
      tone: 'confirm', icon: Send, eyebrow: 'Extra-hours request',
      title: `Request extra hours for ${student?.fullName ?? 'this student'}?`,
      details: [
        ['Student', student ? `${student.fullName} (${student.studentId})` : '—'],
        ['Term', termName || '—'],
        ['Courses', chosen.length ? chosen.map((course) => course.code).join(', ') : 'None selected'],
        ['Extra hours', hours],
        ['Cost', 'EGP 800 per new course, EGP 1,000 per repeat (calculated on submission)'],
      ],
      effects: [
        ['note', 'The Coordinator reviews it; the student is charged only if it is approved.'],
        ['note', 'After approval, the student chooses how to pay.'],
      ],
      confirmLabel: 'Submit request',
    }, () => handleSubmit());
  };

  const handleSubmit = async (e) => {
    e?.preventDefault(); setMessage(''); setError(''); setLoading(true);

    if (!selectedStudent || !selectedTerm) {
      setError('Please select a student and a term.'); setLoading(false); return;
    }

    try {
      const response = await fetch('/api/extra-hours', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        // Send a dummy course ID if none are loaded so the backend catches Probation/Inactive constraints
        body: JSON.stringify({ 
          studentId: selectedStudent, 
          termId: selectedTerm, 
          courses: selectedCourses.length > 0 ? selectedCourses.map(id => ({ courseId: id })) : [{ courseId: '000000000000000000000000' }] 
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(responseErrorMessage(response, result));

      setMessage('Extra hours request submitted successfully!');
      setSelectedCourses([]); setSelectedStudent('');
      await fetchRequests(); 
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleWithdraw = async (id) => {
    try {
      const res = await fetch(`/api/extra-hours/${id}/withdraw`, { method: 'PATCH', credentials: 'include' });
      const data = await res.json();
      if (!res.ok) throw new Error(responseErrorMessage(res, data));
      setMessage('Request withdrawn successfully.'); await fetchRequests();
    } catch (err) { setError(err.message); }
  };

  return (
    <section className="page-content">
      {confirmDialog}
      {withdrawalTarget && <ConfirmDialog tone="caution" eyebrow="Withdraw request" title="Withdraw this extra-hours request?"
        details={[
          ['Student', withdrawalTarget.student?.fullName || '—'],
          ['Courses', `${withdrawalTarget.courses.length} (${withdrawalTarget.totalCreditHours} credit hours)`],
          ['Cost', `EGP ${(withdrawalTarget.totalCostMinor / 100).toLocaleString()}`],
        ]}
        effects={[
          ['lost', 'The request closes as Withdrawn and the Coordinator no longer reviews it.'],
          ['note', 'Submit a new request if the student still needs extra hours.'],
        ]}
        confirmLabel="Withdraw request" cancelLabel="Keep request" onDismiss={() => setWithdrawalTarget(null)} onConfirm={() => { setWithdrawalTarget(null); void handleWithdraw(withdrawalTarget._id); }} />}
      
      <div className="page-heading">
        <h1>Request extra credit hours</h1>
        <Button variant="quiet" onClick={onBack}>Back to Overview</Button>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      {message && <p className="form-success" role="status">{message}</p>}

      <form onSubmit={requestSubmit} className="request-form">
        <div className="form-group">
          <label htmlFor="extra-hours-student">Advising student</label>
          <Dropdown id="extra-hours-student" value={selectedStudent} onChange={(e) => setSelectedStudent(e.target.value)} required>
            <option value="">Choose a student</option>
            {students.map(s => <option key={s.id} value={s.id}>{s.fullName} ({s.studentId})</option>)}
          </Dropdown>
        </div>

        <div className="form-group">
          {termName && <p>Draft term: {termName}</p>}
          <p id="extra-course-label">Courses · EGP 1,000 for repeats, EGP 800 for new courses</p>
          <div className="course-checkbox-list" role="group" aria-labelledby="extra-course-label">
            {/* Shows a message if no courses exist so the user knows it's empty */}
            {courses.length === 0 && <p className="record-meta" style={{ color: '#999' }}>No courses loaded for this student.</p>}
            
            {courses.map(c => (
              <label key={c._id}>
                <input type="checkbox" checked={selectedCourses.includes(c._id)} onChange={() => handleCourseToggle(c._id)} />
                {c.code} - {c.name} ({c.creditHours} credits)
              </label>
            ))}
          </div>
        </div>

        {/* Submit button is enabled as long as a term is loaded */}
        <Button type="submit" variant="primary" disabled={loading || !selectedTerm}>
          {loading ? 'Submitting...' : 'Submit Request'}
        </Button>
      </form>

      <div className="page-heading"><h2>My extra-hours requests</h2></div>
      {requests.length === 0 ? <p>No requests found.</p> : (
        <div className="schedule-table-wrap"><table className="schedule-table">
          <thead><tr><th>Student</th><th>Courses</th><th>Cost</th><th>Status</th><th scope="col" className="row-actions"><span className="visually-hidden">Actions</span></th></tr></thead>
          <tbody>
            {requests.map(req => (
              <tr key={req._id}>
                <td>{req.student?.fullName}</td>
                <td>{req.courses.length} courses ({req.totalCreditHours} hrs)</td>
                <td>{req.totalCostMinor / 100} EGP</td>
                <td><strong>{req.status}</strong></td>
                <td className="row-actions">
                  {req.status === 'Pending' && (
                    <Button variant="danger-outline" compact onClick={() => setWithdrawalTarget(req)}>Withdraw</Button>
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