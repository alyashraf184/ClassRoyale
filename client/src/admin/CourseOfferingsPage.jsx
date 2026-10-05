import { useEffect, useState } from 'react';

export default function CourseOfferingsPage() {
  const [offerings, setOfferings] = useState([]);
  const [courses, setCourses] = useState([]);
  const [terms, setTerms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  
  const [isCreating, setIsCreating] = useState(false);
  const [newOffering, setNewOffering] = useState({
    course: '', term: '', instructors: '', eligibleMajors: '', eligibleSemesters: '',
    groups: [{ type: 'Lecture', groupNumber: 'L1', day: 'Sunday', startTime: '08:00', endTime: '10:00', room: 'H1', maxCapacity: 30 }]
  });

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
    const payload = {
      ...newOffering,
      instructors: newOffering.instructors.split(',').map(i => i.trim()),
      eligibleMajors: newOffering.eligibleMajors.split(',').map(m => m.trim()),
      eligibleSemesters: newOffering.eligibleSemesters.split(',').map(s => Number(s.trim())),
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

  if (loading) return <p>Loading offerings...</p>;

  return (
    <div className="course-offerings-page">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2>Course Offerings</h2>
        <button onClick={() => setIsCreating(!isCreating)}>
          {isCreating ? 'Cancel' : 'Create New Offering'}
        </button>
      </div>

      {error && <p style={{ color: 'red' }}>{error}</p>}

      {isCreating && (
        <form onSubmit={handleCreate} style={{ border: '1px solid #ccc', padding: '15px', marginBottom: '20px' }}>
          <h3>Create Course Offering</h3>
          <div>
            <label>Course: </label>
            <select value={newOffering.course} onChange={e => setNewOffering({...newOffering, course: e.target.value})} required>
              <option value="">Select Course</option>
              {courses.length === 0 && <option disabled>No courses found in database</option>}
              {courses.map(c => <option key={c._id} value={c._id}>{c.code} - {c.name}</option>)}
            </select>
          </div>
          <div>
            <label>Term: </label>
            <select value={newOffering.term} onChange={e => setNewOffering({...newOffering, term: e.target.value})} required>
              <option value="">Select Term</option>
              {terms.length === 0 && <option disabled>No terms found in database</option>}
              {terms.map(t => <option key={t._id} value={t._id}>{t.name}</option>)}
            </select>
          </div>
          <div>
            <label>Instructors (comma separated): </label>
            <input value={newOffering.instructors} onChange={e => setNewOffering({...newOffering, instructors: e.target.value})} required />
          </div>
          <div>
            <label>Eligible Majors (comma separated): </label>
            <input value={newOffering.eligibleMajors} onChange={e => setNewOffering({...newOffering, eligibleMajors: e.target.value})} required />
          </div>
          <div>
            <label>Eligible Semesters (comma separated): </label>
            <input value={newOffering.eligibleSemesters} onChange={e => setNewOffering({...newOffering, eligibleSemesters: e.target.value})} required />
          </div>
          <button type="submit" style={{ marginTop: '10px' }}>Save Offering</button>
        </form>
      )}

      <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: '10px' }}>
        <thead>
          <tr style={{ borderBottom: '1px solid #ccc', textAlign: 'left' }}>
            <th>Course</th>
            <th>Term</th>
            <th>Status</th>
            <th>Slots</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {offerings.map(off => (
            <tr key={off._id} style={{ borderBottom: '1px solid #eee' }}>
              <td>{off.course?.code} - {off.course?.name}</td>
              <td>{off.term?.name}</td>
              <td>
                <span style={{ color: off.isPublished ? 'green' : 'orange' }}>
                  {off.isPublished ? 'Published' : 'Draft'}
                </span>
              </td>
              <td>{off.groups?.length || 0} slots</td>
              <td>
                <button onClick={() => handleTogglePublish(off._id, off.isPublished)}>
                  {off.isPublished ? 'Unpublish' : 'Publish'}
                </button>
                <button onClick={() => handleDelete(off._id)} style={{ marginLeft: '5px', color: 'red' }}>
                  Delete
                </button>
              </td>
            </tr>
          ))}
          {offerings.length === 0 && (
            <tr><td colSpan="5">No course offerings found.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}