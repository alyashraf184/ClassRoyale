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
  const [options, setOptions] = useState(null);
  const [loadingOptions, setLoadingOptions] = useState(false);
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
    setSelectedCourses([]); setSelectedTerm(''); setTermName(''); setCourses([]); setError(''); setOptions(null);

    if (selectedStudent) {
      async function loadOptions() {
        setLoadingOptions(true);
        const response = await fetch('/api/extra-hours/staff/options/' + selectedStudent, {
          signal: controller.signal, credentials: 'include',
        });
        if (response.status === 401) return onSessionExpired();
        
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Unable to load draft courses.');
        if (controller.signal.aborted) return;
        
        // The server says why nothing can be requested (blocked) instead of an empty list.
        setOptions(data);
        setCourses(data.blocked ? [] : data.courses);
        setTermName(data.term?.name ?? '');
        setSelectedTerm(data.blocked ? '' : data.term?._id ?? '');
      }
      loadOptions()
        .catch((e) => { if (!controller.signal.aborted) setError(e.message); })
        .finally(() => { if (!controller.signal.aborted) setLoadingOptions(false); });
    }
    return () => controller.abort();
  }, [selectedStudent]);

  const handleCourseToggle = (courseId) => {
    setSelectedCourses(prev => prev.includes(courseId) ? prev.filter(id => id !== courseId) : [...prev, courseId]);
  };

  const chosen = courses.filter((course) => selectedCourses.includes(course._id));
  const chosenHours = chosen.reduce((sum, course) => sum + Number(course.creditHours || 0), 0);
  const chosenCost = chosen.reduce((sum, course) => sum + course.costPerHourMinor * course.creditHours, 0);
  const overLimit = options && !options.blocked && chosenHours > options.availableHours;
  const egp = (minor) => `EGP ${(minor / 100).toLocaleString()}`;

  const requestSubmit = (e) => {
    e.preventDefault();
    if (!selectedStudent || !selectedTerm) { setError('Please select a student and a term.'); return; }
    if (!chosen.length) { setError('Select at least one course.'); return; }
    if (overLimit) { setError(`The selected courses add ${chosenHours} hours, but only ${options.availableHours} fit.`); return; }
    const student = students.find((item) => item.id === selectedStudent);
    const hours = chosenHours;
    askConfirm({
      tone: 'confirm', icon: Send, eyebrow: 'Extra-hours request',
      title: `Request extra hours for ${student?.fullName ?? 'this student'}?`,
      details: [
        ['Student', student ? `${student.fullName} (${student.studentId})` : '—'],
        ['Term', termName || '—'],
        ['Courses', chosen.length ? chosen.map((course) => course.code).join(', ') : 'None selected'],
        ['Extra hours', hours],
        ['Cost', `${egp(chosenCost)} (EGP 800 per hour for new courses, EGP 1,000 per hour for repeats)`],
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
        body: JSON.stringify({
          studentId: selectedStudent,
          termId: selectedTerm,
          courses: selectedCourses.map((id) => ({ courseId: id })),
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

        {selectedStudent && loadingOptions && <p className="record-meta" role="status">Checking what this student can request…</p>}

        {selectedStudent && !loadingOptions && options?.blocked && (
          <div className="extra-hours-blocked" role="status">
            <strong>Extra hours can’t be requested{termName ? ` for ${termName}` : ''}</strong>
            <p>{options.blocked.message}</p>
          </div>
        )}

        {selectedStudent && !loadingOptions && options && !options.blocked && (
          <div className="form-group">
            <dl className="extra-hours-limits">
              <div><dt>Draft term</dt><dd>{termName}</dd></div>
              <div><dt>Scheduled</dt><dd>{options.scheduledHours} hours</dd></div>
              <div><dt>Allowance</dt><dd>{options.allowedHours} hours</dd></div>
              <div><dt>Maximum total</dt><dd>{options.limit} hours</dd></div>
              <div><dt>Extra hours available</dt><dd>{options.availableHours} hours</dd></div>
            </dl>
            <p className="record-meta">Why: {options.limitRule}. Only courses too long for the remaining allowance are listed; others can be added in the draft builder.</p>
            <p id="extra-course-label">Courses · EGP 800 per hour for new courses, EGP 1,000 per hour for repeats</p>
            <div className="course-checkbox-list" role="group" aria-labelledby="extra-course-label">
              {courses.map((c) => {
                const checked = selectedCourses.includes(c._id);
                const wouldExceed = !checked && chosenHours + c.creditHours > options.availableHours;
                return (
                  <label key={c._id} className={!c.fits || wouldExceed ? 'is-unavailable' : ''}>
                    <input type="checkbox" checked={checked} disabled={!c.fits || wouldExceed} onChange={() => handleCourseToggle(c._id)} />
                    <span>
                      {c.code} - {c.name} ({c.creditHours} hours{c.isRepeat ? ', repeat' : ''}) · {egp(c.costPerHourMinor * c.creditHours)}
                      {!c.fits && <span className="record-meta"> · Needs {c.creditHours} extra hours, only {options.availableHours} available</span>}
                      {c.fits && wouldExceed && <span className="record-meta"> · Doesn’t fit with the courses already selected</span>}
                    </span>
                  </label>
                );
              })}
            </div>
            <p className="extra-hours-total" aria-live="polite">Selected: {chosenHours} of {options.availableHours} hours · {egp(chosenCost)}</p>
          </div>
        )}

        <Button type="submit" variant="primary" disabled={loading || !selectedTerm || !chosen.length || overLimit}>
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