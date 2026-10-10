import { useEffect, useMemo, useState } from 'react';

function parseSemester(value) {
  const match = String(value || '').match(/\d+/);
  return match ? Number(match[0]) : '';
}

function groupOptions(offering, type) {
  return (offering?.groups || []).filter((group) => group.type === type);
}

function emptyCourse() {
  return { courseOffering: '', lectureGroup: '', tutorialGroup: '', labGroup: '' };
}

export default function StandardSchedulesPage({ onSessionExpired }) {
  const [terms, setTerms] = useState([]);
  const [offerings, setOfferings] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [students, setStudents] = useState([]);
  const [termId, setTermId] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({
    term: '', major: 'Computer Science', semester: '1', studyGroup: '', courses: [emptyCourse()],
  });
  const [studentSearch, setStudentSearch] = useState('');
  const [assignmentTemplate, setAssignmentTemplate] = useState({});
  const [saving, setSaving] = useState(false);

  async function api(url, options = {}) {
    const response = await fetch(url, { credentials: 'include', ...options });
    const result = await response.json().catch(() => ({}));
    if (response.status === 401) {
      onSessionExpired();
      throw new Error('Your session expired.');
    }
    if (!response.ok) throw new Error(result.error || 'Request failed.');
    return result;
  }

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [termResult, offeringResult, templateResult, studentResult] =
        await Promise.all([
          api('/api/terms'),
          api('/api/course-offerings'),
          api('/api/standard-schedules/templates'),
          api('/api/standard-schedules/students'),
        ]);
      setTerms(Array.isArray(termResult) ? termResult : termResult.terms || []);
      setOfferings(Array.isArray(offeringResult) ? offeringResult : offeringResult.offerings || []);
      setTemplates(templateResult.templates || []);
      setStudents(studentResult.students || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void loadAll(); }, []);

  const publishedOfferings = useMemo(
    () => offerings.filter((item) => item.isPublished && (!form.term || String(item.term?._id || item.term) === String(form.term))),
    [offerings, form.term],
  );

  const filteredStudents = useMemo(() => {
    const value = studentSearch.trim().toLowerCase();
    if (!value) return students;
    return students.filter((student) =>
      [student.fullName, student.email, student.studentId, student.major, student.currentSemester]
        .join(' ')
        .toLowerCase()
        .includes(value),
    );
  }, [students, studentSearch]);

  function startCreate() {
    setEditing(null);
    setMessage('');
    setError('');
    setForm({
      term: termId || terms[0]?._id || '',
      major: 'CS',
      semester: '1',
      studyGroup: '',
      courses: [emptyCourse()],
    });
  }

  function startEdit(template) {
    setEditing(template);
    setMessage('');
    setError('');
    setForm({
      term: template.term?._id || template.term,
      major: template.major,
      semester: String(template.semester),
      studyGroup: template.studyGroup,
      courses: (template.courses || []).map((item) => ({
        courseOffering: item.courseOffering?._id || item.courseOffering,
        lectureGroup: item.lectureGroup || '',
        tutorialGroup: item.tutorialGroup || '',
        labGroup: item.labGroup || '',
      })),
    });
  }

  function updateCourse(index, key, value) {
    setForm((current) => {
      const courses = current.courses.map((course, i) =>
        i === index ? { ...course, [key]: value } : course,
      );
      return { ...current, courses };
    });
  }

  function selectOffering(index, offeringId) {
    const offering = offerings.find((item) => String(item._id) === String(offeringId));
    setForm((current) => {
      const courses = current.courses.map((course, i) =>
        i === index
          ? {
              ...course,
              courseOffering: offeringId,
              lectureGroup: groupOptions(offering, 'Lecture')[0]?.groupNumber || '',
              tutorialGroup: groupOptions(offering, 'Tutorial')[0]?.groupNumber || '',
              labGroup: groupOptions(offering, 'Lab')[0]?.groupNumber || '',
            }
          : course,
      );
      return { ...current, courses };
    });
  }

  async function saveTemplate(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const payload = {
        term: form.term,
        major: form.major,
        semester: Number(form.semester),
        studyGroup: form.studyGroup,
        courses: form.courses.filter((course) => course.courseOffering),
      };
      const result = editing
        ? await api(`/api/standard-schedules/templates/${editing._id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          })
        : await api('/api/standard-schedules/templates', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
      setMessage(editing ? 'Standard schedule template updated.' : 'Standard schedule template created.');
      setEditing(null);
      setForm({ term: '', major: 'Computer Science', semester: '1', studyGroup: '', courses: [emptyCourse()] });
      setTemplates((current) => {
        const item = result.template;
        const exists = current.some((template) => template._id === item._id);
        return exists ? current.map((template) => template._id === item._id ? item : template) : [...current, item];
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function togglePublish(template) {
    try {
      const result = await api(`/api/standard-schedules/templates/${template._id}/publish`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isPublished: !template.isPublished }),
      });
      setTemplates((current) => current.map((item) =>
        item._id === template._id ? { ...item, isPublished: result.template.isPublished } : item,
      ));
    } catch (err) {
      setError(err.message);
    }
  }

  async function assignStudent(student) {
    const templateId = assignmentTemplate[student.id];
    if (!templateId) return;
    setError('');
    setMessage('');
    try {
      await api(`/api/standard-schedules/students/${student.id}/standard-group`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ templateId }),
      });
      setMessage(`${student.fullName} was assigned and their processed schedule was created.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  if (loading) return <p className="profile-status">Loading standard schedules…</p>;

  return (
    <div className="schedule-admin">
      <div className="admin-subheading">
        <div>
          <p className="eyebrow">SCHEDULE TEMPLATES</p>
          <h2>Standard schedule groups</h2>
          <p>Create or update a published template, then assign normal students to it.</p>
        </div>
        <button type="button" className="submit-button" onClick={startCreate}>New template</button>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      {message && <p className="schedule-success" role="status">{message}</p>}

      {(editing || form.term || form.studyGroup) && (
        <form className="schedule-form" onSubmit={saveTemplate}>
          <div className="schedule-form-grid">
            <label>Academic term
              <select value={form.term} onChange={(e) => setForm({ ...form, term: e.target.value })} required>
                <option value="">Select term</option>
                {terms.map((term) => <option key={term._id} value={term._id}>{term.name}</option>)}
              </select>
            </label>
            <label>Major
              <select value={form.major} onChange={(e) => setForm({ ...form, major: e.target.value })}>
                <option value="Computer Science">Computer Science</option>
                <option value="DMET">DMET</option>
              </select>
            </label>
            <label>Semester
              <input type="number" min="1" max="10" value={form.semester} onChange={(e) => setForm({ ...form, semester: e.target.value })} required />
            </label>
            <label>Study group
              <input placeholder="e.g. 1" value={form.studyGroup} onChange={(e) => setForm({ ...form, studyGroup: e.target.value })} required />
            </label>
          </div>

          <h3>Registered courses and selected groups</h3>
          {form.courses.map((course, index) => {
            const offering = offerings.find((item) => String(item._id) === String(course.courseOffering));
            return (
              <div className="template-course-row" key={index}>
                <select value={course.courseOffering} onChange={(e) => selectOffering(index, e.target.value)}>
                  <option value="">Select published course</option>
                  {publishedOfferings.map((item) => (
                    <option key={item._id} value={item._id}>{item.course?.code} — {item.course?.name}</option>
                  ))}
                </select>
                <select value={course.lectureGroup} onChange={(e) => updateCourse(index, 'lectureGroup', e.target.value)} disabled={!offering}>
                  <option value="">No lecture</option>
                  {groupOptions(offering, 'Lecture').map((group) => <option key={group.groupNumber} value={group.groupNumber}>Lecture {group.groupNumber} · {group.day} {group.startTime}</option>)}
                </select>
                <select value={course.tutorialGroup} onChange={(e) => updateCourse(index, 'tutorialGroup', e.target.value)} disabled={!offering}>
                  <option value="">No tutorial</option>
                  {groupOptions(offering, 'Tutorial').map((group) => <option key={group.groupNumber} value={group.groupNumber}>Tutorial {group.groupNumber} · {group.day} {group.startTime}</option>)}
                </select>
                <select value={course.labGroup} onChange={(e) => updateCourse(index, 'labGroup', e.target.value)} disabled={!offering}>
                  <option value="">No lab</option>
                  {groupOptions(offering, 'Lab').map((group) => <option key={group.groupNumber} value={group.groupNumber}>Lab {group.groupNumber} · {group.day} {group.startTime}</option>)}
                </select>
                <button type="button" className="text-button" onClick={() => setForm((current) => ({ ...current, courses: current.courses.filter((_, i) => i !== index) }))}>Remove</button>
              </div>
            );
          })}
          <div className="schedule-form-actions">
            <button type="button" className="text-button" onClick={() => setForm((current) => ({ ...current, courses: [...current.courses, emptyCourse()] }))}>+ Add course</button>
            <button type="submit" className="submit-button" disabled={saving}>{saving ? 'Saving…' : editing ? 'Update template' : 'Create template'}</button>
            <button type="button" className="text-button" onClick={() => { setEditing(null); setForm({ term: '', major: 'Computer Science', semester: '1', studyGroup: '', courses: [emptyCourse()] }); }}>Cancel</button>
          </div>
        </form>
      )}

      <div className="schedule-table-wrap">
        <table className="schedule-table">
          <thead><tr><th>Term</th><th>Major</th><th>Semester</th><th>Group</th><th>Courses</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {templates.map((template) => (
              <tr key={template._id}>
                <td>{template.term?.name || '—'}</td>
                <td>{template.major}</td>
                <td>{template.semester}</td>
                <td>{template.studyGroup}</td>
                <td>{template.courses?.length || 0}</td>
                <td>{template.isPublished ? 'Published' : 'Draft'}</td>
                <td>
                  <button type="button" onClick={() => startEdit(template)}>Edit</button>
                  <button type="button" onClick={() => togglePublish(template)}>{template.isPublished ? 'Unpublish' : 'Publish'}</button>
                </td>
              </tr>
            ))}
            {!templates.length && <tr><td colSpan="7">No standard schedule templates yet.</td></tr>}
          </tbody>
        </table>
      </div>

      <section className="student-assignment-section">
        <div className="admin-subheading">
          <div><p className="eyebrow">STUDENT ASSIGNMENTS</p><h2>Assign normal students</h2></div>
          <input className="schedule-search" placeholder="Search student…" value={studentSearch} onChange={(e) => setStudentSearch(e.target.value)} />
        </div>
        <div className="schedule-table-wrap">
          <table className="schedule-table">
            <thead><tr><th>Student</th><th>ID</th><th>Major</th><th>Semester</th><th>Current group</th><th>Assign</th></tr></thead>
            <tbody>
              {filteredStudents.map((student) => (
                <tr key={student.id}>
                  <td>{student.fullName}<br /><small>{student.email}</small></td>
                  <td>{student.studentId || '—'}</td>
                  <td>{student.major || '—'}</td>
                  <td>{student.currentSemester || '—'}</td>
                  <td>{student.standardScheduleGroup ? `${student.standardScheduleGroup.major} / ${student.standardScheduleGroup.studyGroup}` : 'Unassigned'}</td>
                  <td>
                    <select value={assignmentTemplate[student.id] || ''} onChange={(e) => setAssignmentTemplate({ ...assignmentTemplate, [student.id]: e.target.value })}>
                      <option value="">Select published group</option>
                      {templates.filter((template) =>
                        template.isPublished &&
                        template.major === student.major &&
                        template.semester === parseSemester(student.currentSemester)
                      ).map((template) => (
                        <option key={template._id} value={template._id}>{template.studyGroup} · {template.term?.name}</option>
                      ))}
                    </select>
                    <button type="button" onClick={() => assignStudent(student)}>Assign</button>
                  </td>
                </tr>
              ))}
              {!filteredStudents.length && <tr><td colSpan="6">No normal students found.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
