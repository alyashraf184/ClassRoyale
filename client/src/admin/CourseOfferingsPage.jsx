import { useEffect, useState } from 'react';

const MAJORS = ['MET', 'DMET'];

export default function CourseOfferingsPage() {
  const [offerings, setOfferings] = useState([]);
  const [courses, setCourses] = useState([]);
  const [terms, setTerms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  
  const [isCreating, setIsCreating] = useState(false);
  const [newOffering, setNewOffering] = useState({
    course: '', term: '', instructors: '', eligibleMajors: [], eligibleSemesters: '',
    lectureSlots: 0, tutorialSlots: 0, labSlots: 0,
    groups: [{ type: 'Lecture', groupNumber: 'L1', day: 'Sunday', startTime: '08:00', endTime: '10:00', room: 'H1', maxCapacity: 30 }]
  });
  const selectedCourse = courses.find(course => course._id === newOffering.course);
  const weeklySlotTotal = Number(newOffering.lectureSlots) + Number(newOffering.tutorialSlots) + Number(newOffering.labSlots);
  const requiredWeeklySlots = selectedCourse ? selectedCourse.creditHours / 2 : 0;

  useEffect(() => {
    async function fetchData() {
      try {
        const offRes = await fetch('/api/course-offerings', { credentials: 'include' });
        const courseRes = await fetch('/api/courses', { credentials: 'include' });
        const termRes = await fetch('/api/terms', { credentials: 'include' });

        // Safely parse offerings
        if (offRes.ok) {
          const data = await offRes.json();
          setOfferings(Array.isArray(data) ? data : (data.offerings || []));
        }

        // Safely parse courses (handles both raw array and {courses: [...]})
        if (courseRes.ok) {
          const data = await courseRes.json();
          setCourses(Array.isArray(data) ? data : (data.courses || []));
        }

        // Safely parse terms (handles both raw array and {terms: [...]})
        if (termRes.ok) {
          const data = await termRes.json();
          setTerms(Array.isArray(data) ? data : (data.terms || []));
        }

      } catch (err) {
        setError('Unable to load data. Please refresh.');
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    fetchData();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    if (!selectedCourse || weeklySlotTotal !== requiredWeeklySlots) {
      setError(`Weekly lecture, tutorial and lab slots must total exactly ${requiredWeeklySlots} for the selected course.`);
      return;
    }
    const payload = {
      ...newOffering,
      instructors: newOffering.instructors.split(',').map(i => i.trim()).filter(Boolean),
      eligibleSemesters: newOffering.eligibleSemesters.split(',').map(s => Number(s.trim())),
      lectureSlots: Number(newOffering.lectureSlots),
      tutorialSlots: Number(newOffering.tutorialSlots),
      labSlots: Number(newOffering.labSlots),
    };

    try {
      const res = await fetch('/api/course-offerings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create');
      
      setOfferings([...offerings, data]);
      setIsCreating(false);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this offering?')) return;
    try {
      const res = await fetch(`/api/course-offerings/${id}`, { method: 'DELETE', credentials: 'include' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete');
      setOfferings(offerings.filter(o => o._id !== id));
    } catch (err) {
      setError(err.message);
    }
  };

  const handleTogglePublish = async (id, currentStatus) => {
    try {
      const res = await fetch(`/api/course-offerings/${id}/publish`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ isPublished: !currentStatus })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update');
      setOfferings(offerings.map(o => o._id === id ? { ...o, isPublished: !currentStatus } : o));
    } catch (err) {
      setError(err.message);
    }
  };

  if (loading) return <p className="profile-status" role="status">Loading offerings…</p>;

  return (
    <div className="course-offerings-page">
      <div className="admin-panel-heading">
        <h2>Course offerings</h2>
        <button type="button" className="submit-button admin-add-button" onClick={() => setIsCreating(!isCreating)}>
          {isCreating ? 'Cancel' : 'Create New Offering'}
        </button>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}

      {isCreating && (
        <form className="admin-form offering-form" onSubmit={handleCreate}>
          <h3>Create course offering</h3>
          <div className="admin-field offering-course-field">
            <label htmlFor="offering-course">Course</label>
            <select id="offering-course" value={newOffering.course} onChange={e => setNewOffering({...newOffering, course: e.target.value})} required>
              <option value="">Select Course</option>
              {courses.length === 0 && <option disabled>No courses found in database</option>}
              {courses.map(c => <option key={c._id} value={c._id}>{c.code} - {c.name} ({c.creditHours} credits)</option>)}
            </select>
          </div>
          {selectedCourse && (
            <fieldset className="offering-slot-allocation">
              <legend>Weekly session allocation</legend>
              <p className="offering-slot-help">
                {selectedCourse.creditHours} credit hours require exactly {requiredWeeklySlots} weekly slots
                (2 hours per slot).
              </p>
              <div className="offering-slot-grid">
                {[
                  ['lectureSlots', 'Lectures per week'],
                  ['tutorialSlots', 'Tutorials per week'],
                  ['labSlots', 'Labs per week'],
                ].map(([field, label]) => (
                  <div className="admin-field" key={field}>
                    <label htmlFor={`offering-${field}`}>{label}</label>
                    <input id={`offering-${field}`} type="number" min="0" max={requiredWeeklySlots}
                      step="1" required value={newOffering[field]}
                      onChange={e => setNewOffering(current => ({ ...current, [field]: e.target.value }))} />
                  </div>
                ))}
              </div>
              <p className={`offering-slot-total${weeklySlotTotal === requiredWeeklySlots ? ' is-complete' : ''}`} aria-live="polite">
                Weekly slots assigned: {weeklySlotTotal} of {requiredWeeklySlots} required.
              </p>
            </fieldset>
          )}
          <div className="admin-form-grid offering-details-grid">
            <div className="admin-field">
              <label htmlFor="offering-term">Term</label>
              <select id="offering-term" value={newOffering.term} onChange={e => setNewOffering({...newOffering, term: e.target.value})} required>
                <option value="">Select Term</option>
                {terms.length === 0 && <option disabled>No terms found in database</option>}
                {terms.map(t => <option key={t._id} value={t._id}>{t.name}</option>)}
              </select>
            </div>
            <div className="admin-field">
              <label htmlFor="offering-instructors">Instructor GUC emails (comma separated)</label>
              <input id="offering-instructors" type="text" placeholder="name@guc.edu.eg, another@guc.edu.eg"
                value={newOffering.instructors} onChange={e => setNewOffering({...newOffering, instructors: e.target.value})} required />
              <small>Each email must belong to an active Teaching Assistant or Advisor account.</small>
            </div>
            <div className="admin-field">
              <label htmlFor="offering-semesters">Eligible semesters (comma separated)</label>
              <input id="offering-semesters" value={newOffering.eligibleSemesters} onChange={e => setNewOffering({...newOffering, eligibleSemesters: e.target.value})} required />
            </div>
            <fieldset className="admin-field offering-majors">
              <legend>Eligible majors</legend>
              <div className="offering-major-options">
                {MAJORS.map((major) => (
                  <label key={major}>
                    <input type="checkbox" checked={newOffering.eligibleMajors.includes(major)}
                      onChange={e => setNewOffering(current => ({
                        ...current,
                        eligibleMajors: e.target.checked
                          ? [...current.eligibleMajors, major]
                          : current.eligibleMajors.filter(value => value !== major),
                      }))} />
                    {major}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
          <div className="admin-form-actions"><button type="submit" className="submit-button">Save offering</button></div>
        </form>
      )}

      <div className="admin-table-wrap">
      <table className="admin-table">
        <thead>
          <tr>
            <th>Course</th>
            <th>Term</th>
            <th>Status</th>
            <th>Weekly sessions</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {offerings.map(off => (
            <tr key={off._id}>
              <td>{off.course?.code} - {off.course?.name}</td>
              <td>{off.term?.name}</td>
              <td>
                <span className={`status-badge ${off.isPublished ? 'is-published' : 'is-draft'}`}>
                  {off.isPublished ? 'Published' : 'Draft'}
                </span>
              </td>
              <td>
                {off.lectureSlots} lecture · {off.tutorialSlots} tutorial · {off.labSlots} lab
              </td>
              <td>
                <div className="table-actions">
                <button type="button" className="table-action" onClick={() => handleTogglePublish(off._id, off.isPublished)}>
                  {off.isPublished ? 'Unpublish' : 'Publish'}
                </button>
                <button type="button" className="table-action table-action-danger" onClick={() => handleDelete(off._id)}>
                  Delete
                </button>
                </div>
              </td>
            </tr>
          ))}
          {offerings.length === 0 && (
            <tr><td colSpan="5">No course offerings found.</td></tr>
          )}
        </tbody>
      </table>
      </div>
    </div>
  );
}
