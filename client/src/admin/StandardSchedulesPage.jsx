import useNavigationState from '../hooks/useNavigationState.js';
import { Change, useConfirm } from '../components/ConfirmDialog.jsx';
import { PencilLine, Users } from 'lucide-react';
import Button from '../components/Button.jsx';
import IconButton from '../components/IconButton.jsx';
import Dropdown from '../components/Dropdown.jsx';
import { useEffect, useMemo, useState } from 'react';
import LoadingState from '../components/LoadingState.jsx';
import MajorBadge from '../components/MajorBadge.jsx';

function groupOptions(offering, type) {
  return (offering?.groups || []).filter((group) => group.type === type);
}

function slotLabel(offering, type, selectedGroup) {
  const group = groupOptions(offering, type).find((item) => item.groupNumber === selectedGroup)
    || groupOptions(offering, type)[0];
  if (!group) return `No ${type.toLowerCase()} slot`;
  return `${type} ${group.groupNumber} · ${(group.meetings?.length ? group.meetings : [group]).map((m) => `${m.day} ${m.startTime}–${m.endTime} · ${m.room}`).join('; ')}`;
}

const semesterOf = (value) => Number(String(value || '').match(/\d+/)?.[0]);
// How many study groups a term gives a major's semester (set in Academic terms).
const studyGroupCount = (term, major, semester) =>
  term?.studyGroups?.find((entry) => entry.major === major && entry.semester === Number(semester))?.count ?? 0;
const numbersUpTo = (count) => Array.from({ length: count }, (_, index) => String(index + 1));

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
  const [formOpen, setFormOpen] = useNavigationState(false);
  const [form, setForm] = useState({
    term: '', major: 'CSEN', semester: '1', studyGroup: '', courses: [emptyCourse()],
  });
  const [studentSearch, setStudentSearch] = useState('');
  const [assignmentTemplate, setAssignmentTemplate] = useState({});
  const [saving, setSaving] = useState(false);
  const [confirmDialog, askConfirm] = useConfirm();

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
    () => offerings.filter((item) => {
      const chosen = form.courses.some((course) => String(course.courseOffering) === String(item._id));
      return chosen || (item.isPublished && (!form.term || String(item.term?._id || item.term) === String(form.term))
        && (!item.eligibleMajors || item.eligibleMajors.includes(form.major))
        && (!item.eligibleSemesters || item.eligibleSemesters.includes(Number(form.semester))));
    }),
    [offerings, form.term, form.major, form.semester, form.courses],
  );
  const formTerm = terms.find((term) => String(term._id) === String(form.term));
  const formGroupCount = studyGroupCount(formTerm, form.major, form.semester);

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
    setFormOpen(true);
    setEditing(null);
    setMessage('');
    setError('');
    setForm({
      term: termId || terms[0]?._id || '',
      major: 'CSEN',
      semester: '1',
      studyGroup: '',
      courses: [emptyCourse()],
    });
  }

  function startEdit(template) {
    setFormOpen(true);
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

  // Editing a published template changes the timetable new students are assigned.
  function requestSaveTemplate(event) {
    event.preventDefault();
    if (!editing?.isPublished) { void saveTemplate(); return; }
    const assigned = students.filter((student) => String(student.standardScheduleGroup?._id ?? student.standardScheduleGroup ?? '') === String(editing._id)).length;
    askConfirm({
      tone: 'caution', icon: PencilLine, eyebrow: 'Edit published template',
      title: `Save changes to ${editing.major} semester ${editing.semester}, group ${editing.studyGroup}?`,
      details: [
        ['Template', `${editing.major} · semester ${editing.semester} · group ${editing.studyGroup}`],
        ['Term', editing.term?.name ?? '—'],
        ['Students assigned', assigned],
      ],
      effects: [
        ['note', 'It is published, so every new assignment to this group uses the updated timetable straight away.'],
        ['kept', 'Students already assigned keep their current processed schedule until they are reassigned.'],
      ],
      confirmLabel: 'Save template',
    }, () => saveTemplate());
  }

  async function saveTemplate(event) {
    event?.preventDefault();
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
      setFormOpen(false);
      setForm({ term: '', major: 'CSEN', semester: '1', studyGroup: '', courses: [emptyCourse()] });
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

  // Moving a student who already has a group replaces their processed schedule.
  function requestAssign(student) {
    const studyGroup = assignmentTemplate[student.id];
    if (!studyGroup) return;
    const current = student.standardScheduleGroup;
    if (!current) { void assignStudent(student); return; }
    askConfirm({
      tone: 'caution', icon: Users, eyebrow: 'Change standard group',
      title: `Move ${student.fullName} to group ${studyGroup}?`,
      details: [
        ['Student', `${student.fullName}${student.studentId ? ` · ${student.studentId}` : ''}`],
        ['Group', <Change from={`${current.major} / ${current.studyGroup}`} to={`${student.major} / ${studyGroup}`} />],
      ],
      effects: [
        ['lost', 'Their current processed schedule is replaced by the new group’s timetable.'],
        ['note', 'Their seats move from the old group’s classes to the new group’s, and they are notified.'],
      ],
      confirmLabel: 'Move student', cancelLabel: 'Keep current group',
    }, () => assignStudent(student));
  }

  async function assignStudent(student) {
    const studyGroup = assignmentTemplate[student.id];
    if (!studyGroup) return;
    setError('');
    setMessage('');
    try {
      await api(`/api/standard-schedules/students/${student.id}/standard-group`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studyGroup }),
      });
      setMessage(`${student.fullName} was assigned and their processed schedule was created.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  // A student is assigned within the latest term that has a published template for their major
  // and semester; the choices are that term's study groups.
  function assignmentGroups(student) {
    const semester = semesterOf(student.currentSemester);
    const published = templates.filter((template) => template.isPublished && template.major === student.major && template.semester === semester);
    const termStart = (template) => new Date(terms.find((term) => String(term._id) === String(template.term?._id || template.term))?.termStart || 0);
    const latest = published.sort((a, b) => termStart(b) - termStart(a))[0];
    if (!latest) return [];
    const termId = String(latest.term?._id || latest.term);
    const term = terms.find((item) => String(item._id) === termId);
    return numbersUpTo(studyGroupCount(term, student.major, semester)).map((group) => ({
      group,
      available: published.some((template) => String(template.term?._id || template.term) === termId && template.studyGroup === group),
    }));
  }

  if (loading) return <LoadingState label="Loading standard schedules" />;

  return (
    <div className="schedule-admin">
      {confirmDialog}
      <div className="admin-subheading">
        <div>
          <h2>Standard schedule groups</h2>
          <p>Create or update a published template, then assign normal students to it.</p>
        </div>
        <Button type="button" variant="primary" onClick={startCreate}>New template</Button>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      {message && <p className="schedule-success" role="status">{message}</p>}

      {formOpen && (
        <form className="schedule-form" onSubmit={requestSaveTemplate}>
          <div className="schedule-form-grid">
            <label>Academic term
              <Dropdown value={form.term} onChange={(e) => setForm({ ...form, term: e.target.value })} required>
                <option value="">Select term</option>
                {terms.map((term) => <option key={term._id} value={term._id}>{term.name}</option>)}
              </Dropdown>
            </label>
            <label>Major
              <Dropdown value={form.major} onChange={(e) => setForm({ ...form, major: e.target.value })}>
                <option value="CSEN">CSEN</option>
                <option value="DMET">DMET</option>
              </Dropdown>
            </label>
            <label>Semester
              <input type="number" min="1" max="10" value={form.semester} onChange={(e) => setForm({ ...form, semester: e.target.value })} required />
            </label>
            <label>Study group
              <Dropdown value={form.studyGroup} onChange={(e) => setForm({ ...form, studyGroup: e.target.value })} required disabled={!formGroupCount && !form.studyGroup}>
                <option value="">{formGroupCount ? 'Select group' : 'No study groups'}</option>
                {numbersUpTo(formGroupCount).map((group) => <option key={group} value={group}>Group {group}</option>)}
                {form.studyGroup && Number(form.studyGroup) > formGroupCount && (
                  <option value={form.studyGroup}>Group {form.studyGroup} (not in this term's study groups)</option>
                )}
              </Dropdown>
            </label>
          </div>

          {formTerm && !formGroupCount && (
            <p className="form-error" role="status">
              {formTerm.name} has no study groups for {form.major} semester {form.semester}. An administrator sets them in Academic terms.
            </p>
          )}
          <h3>Registered courses and selected groups</h3>
          {form.courses.map((course, index) => {
            const offering = offerings.find((item) => String(item._id) === String(course.courseOffering));
            return (
              <div className="template-course-row" key={index}>
                <Dropdown value={course.courseOffering} onChange={(e) => selectOffering(index, e.target.value)}>
                  <option value="">Select published course</option>
                  {publishedOfferings.map((item) => (
                    <option key={item._id} value={item._id}>{item.course?.code} — {item.course?.name}</option>
                  ))}
                </Dropdown>
                {['Lecture', 'Tutorial', 'Lab'].map((type) => {
                  const key = `${type.toLowerCase()}Group`;
                  const groups = groupOptions(offering, type);
                  return <div className="template-course-slot" key={type}>
                    <label>{type} group
                      <Dropdown value={course[key]} disabled={!groups.length} onChange={(event) => updateCourse(index, key, event.target.value)} required={groups.length > 0}>
                        <option value="">{groups.length ? 'Select group' : `No ${type.toLowerCase()} slot`}</option>
                        {groups.map((group) => <option key={group.groupNumber} value={group.groupNumber}>Group {group.groupNumber}</option>)}
                      </Dropdown>
                    </label>
                    {course[key] && <div>{slotLabel(offering, type, course[key])}</div>}
                  </div>;
                })}
                <IconButton kind="delete" label={`Remove course ${index + 1}`} onClick={() => setForm((current) => ({ ...current, courses: current.courses.filter((_, i) => i !== index) }))} />
              </div>
            );
          })}
          <div className="schedule-form-actions">
            <Button type="button" variant="quiet" onClick={() => setForm((current) => ({ ...current, courses: [...current.courses, emptyCourse()] }))}>+ Add course</Button>
            <Button type="submit" variant="primary" disabled={saving}>{saving ? 'Saving…' : editing ? 'Update template' : 'Create template'}</Button>
            <Button type="button" variant="quiet" onClick={() => { setFormOpen(false); setEditing(null); setForm({ term: '', major: 'CSEN', semester: '1', studyGroup: '', courses: [emptyCourse()] }); }}>Cancel</Button>
          </div>
        </form>
      )}

      <div className="schedule-table-wrap">
        <table className="schedule-table">
          <thead><tr><th>Term</th><th>Major</th><th>Semester</th><th>Group</th><th>Courses</th><th>Status</th><th scope="col" className="row-actions"><span className="visually-hidden">Actions</span></th></tr></thead>
          <tbody>
            {templates.map((template) => (
              <tr key={template._id}>
                <td>{template.term?.name || '—'}</td>
                <td><MajorBadge major={template.major} /></td>
                <td>{template.semester}</td>
                <td>{template.studyGroup}</td>
                <td>{template.courses?.length || 0}</td>
                <td>{template.isPublished ? 'Published' : 'Draft'}</td>
                <td className="row-actions">
                  <div className="table-actions">
                    {/* The hidden "Unpublish" sets the width, so the row doesn't shift when the label changes. */}
                    <Button type="button" compact onClick={() => togglePublish(template)}>
                      <span className="publish-toggle-label">
                        <span className="publish-toggle-sizer" aria-hidden="true">Unpublish</span>
                        <span>{template.isPublished ? 'Unpublish' : 'Publish'}</span>
                      </span>
                    </Button>
                    <IconButton kind="edit" label={`Edit ${template.major} semester ${template.semester} group ${template.studyGroup} template`} onClick={() => startEdit(template)} />
                  </div>
                </td>
              </tr>
            ))}
            {!templates.length && <tr><td colSpan="7">No standard schedule templates yet.</td></tr>}
          </tbody>
        </table>
      </div>

      <section className="student-assignment-section">
        <div className="admin-subheading">
          <div><h2>Assign normal students</h2></div>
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
                  <td><MajorBadge major={student.major} fallback="—" /></td>
                  <td>{student.currentSemester || '—'}</td>
                  <td>{student.standardScheduleGroup ? `${student.standardScheduleGroup.major} / ${student.standardScheduleGroup.studyGroup}` : 'Unassigned'}</td>
                  <td>
                    <Dropdown value={assignmentTemplate[student.id] || ''} onChange={(e) => setAssignmentTemplate({ ...assignmentTemplate, [student.id]: e.target.value })}>
                      <option value="">Select group</option>
                      {assignmentGroups(student).map(({ group, available }) => (
                        <option key={group} value={group} disabled={!available}>
                          Group {group}{available ? '' : ' (template unavailable)'}
                        </option>
                      ))}
                    </Dropdown>
                    <Button type="button" onClick={() => requestAssign(student)}>Assign</Button>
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
