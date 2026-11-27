import ConfirmDialog, { Change, useConfirm } from '../components/ConfirmDialog.jsx';
import { responseErrorMessage, withReason } from '../utils/apiErrors.js';
import { semesterSeason } from '../utils/semester.js';
import { PencilLine, Trash2 } from 'lucide-react';
import Button from '../components/Button.jsx';
import IconButton from '../components/IconButton.jsx';
import useNavigationState from '../hooks/useNavigationState.js';
import Dropdown from '../components/Dropdown.jsx';
import { useEffect, useState } from 'react';
import CourseImport from './CourseImport.jsx';
import LoadingState from '../components/LoadingState.jsx';

const TYPES = [
  ['core', 'Core'],
  ['elective', 'Elective'],
  ['huma', 'Humanities'],
];
const FACULTIES = ['CSEN', 'DMET'];
const PROGRAMMES = FACULTIES;
const SEASONS = ['Winter', 'Spring', 'Summer'];

const emptyForm = {
  code: '',
  name: '',
  creditHours: '2',
  type: 'core',
  faculty: 'CSEN',
  majors: ['CSEN'],
  recommendedSemester: '1',
  offeringSeasons: ['Winter', 'Spring'],
  prerequisites: [],
};

const typeLabel = (type) => TYPES.find(([value]) => value === type)?.[1] ?? type;

export default function CoursesPage({ onSessionExpired }) {
  const [courses, setCourses] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [isCreating, setIsCreating] = useNavigationState(false);
  const [detail, setDetail] = useState(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [isViewing, setIsViewing] = useNavigationState(false);
  const [isImporting, setIsImporting] = useNavigationState(false);
  const [editingCourse, setEditingCourse] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  // Editing from the list returns to the list; editing from the details page returns there.
  const [editFromList, setEditFromList] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [prerequisiteFilter, setPrerequisiteFilter] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState('');
  async function loadCourses() {
    setIsLoading(true);
    setLoadError('');
    try {
      const response = await fetch('/api/courses', { credentials: 'include' });
      if (response.status === 401) return onSessionExpired();
      const result = await response.json();
      if (!response.ok) throw new Error(responseErrorMessage(response, result));
      setCourses(result.courses);
    } catch (failure) {
      setLoadError(withReason('Courses could not be loaded', failure));
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => { void loadCourses(); }, []);

  async function openDetails(courseId) {
    setIsViewing(true);
    setDetail(null);
    setDetailError('');
    setDeleteError('');
    setDeleteTarget(null);
    setNotice('');
    setIsLoadingDetail(true);
    try {
      const response = await fetch(`/api/courses/${courseId}`, { credentials: 'include' });
      if (response.status === 401) return onSessionExpired();
      const result = await response.json();
      if (!response.ok) throw new Error(responseErrorMessage(response, result));
      setDetail(result);
    } catch (failure) {
      setDetailError(withReason('The course details could not be loaded', failure));
    } finally {
      setIsLoadingDetail(false);
    }
  }

  function openDetailsByCode(code) {
    const match = courses.find((course) => course.code === code);
    if (match) void openDetails(match._id);
  }

  async function deleteCourse(target) {
    setIsDeleting(true);
    setDeleteError('');
    setNotice('');
    try {
      const response = await fetch(`/api/courses/${target._id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (response.status === 401) return onSessionExpired();
      const result = await response.json();
      if (!response.ok) {
        setDeleteError(result.error ?? 'The course could not be deleted.');
        setDeleteTarget(null);
        return;
      }
      setIsViewing(false);
      setNotice(`${result.deleted.code} – ${result.deleted.name} was deleted.`);
      await loadCourses();
    } catch (failure) {
      setDeleteError(withReason('The course could not be deleted', failure));
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  }

  function openForm(course = null, fromList = false) {
    setEditingCourse(course);
    setEditFromList(fromList);
    setForm(course
      ? {
        code: course.code,
        name: course.name,
        creditHours: String(course.creditHours),
        type: course.type,
        faculty: course.faculty,
        majors: course.majors?.length ? [...course.majors] : [course.faculty],
        recommendedSemester: String(course.recommendedSemester),
        offeringSeasons: [...course.offeringSeasons],
        prerequisites: [...course.prerequisites],
      }
      : emptyForm);
    setPrerequisiteFilter('');
    setFieldErrors({});
    setFormError('');
    setNotice('');
    setIsCreating(true);
  }

  function setField(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  }

  function togglePrerequisite(code) {
    setField(
      'prerequisites',
      form.prerequisites.includes(code)
        ? form.prerequisites.filter((item) => item !== code)
        : [...form.prerequisites, code],
    );
  }

  const [confirmDialog, askConfirm] = useConfirm();

  // Credit hours set how many weekly sessions every offering of the course must have.
  function requestSave(event) {
    event.preventDefault();
    const before = editingCourse ? Number(editingCourse.creditHours) : null;
    const after = Number(form.creditHours);
    if (!editingCourse || before === after || !Number.isFinite(after)) { void handleSubmit(); return; }
    askConfirm({
      tone: 'caution', icon: PencilLine, eyebrow: 'Change credit hours',
      title: `Change ${editingCourse.code} from ${before} to ${after} credit hours?`,
      details: [
        ['Course', `${editingCourse.code} – ${editingCourse.name}`],
        ['Credit hours', <Change from={before} to={after} />],
        ['Weekly sessions per offering', <Change from={before / 2} to={after / 2} />],
      ],
      effects: [
        ['lost', `Until each existing offering is edited to total ${after / 2} weekly sessions, saving it fails — including publishing it and assigning students to its groups.`],
        ['note', 'New offerings must use the new total.'],
      ],
      confirmLabel: 'Change credit hours',
    }, () => handleSubmit());
  }

  async function handleSubmit(event) {
    event?.preventDefault();
    setFormError('');
    setFieldErrors({});
    setIsSaving(true);
    try {
      const response = await fetch(editingCourse ? `/api/courses/${editingCourse._id}` : '/api/courses', {
        method: editingCourse ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(form),
      });
      if (response.status === 401) return onSessionExpired();
      const result = await response.json();
      if (!response.ok) {
        setFormError(result.error ?? `The course could not be ${editingCourse ? 'updated' : 'created'}.`);
        setFieldErrors(result.fieldErrors ?? {});
        return;
      }
      const message = `${result.course.code} – ${result.course.name} was ${editingCourse ? 'updated' : 'created'}.`;
      setIsCreating(false);
      await loadCourses();
      if (editingCourse && !editFromList) await openDetails(editingCourse._id);
      setNotice(message);
    } catch (failure) {
      setFormError(withReason('The course could not be saved', failure));
    } finally {
      setIsSaving(false);
    }
  }

  const deleteDialog = deleteTarget && (
    <ConfirmDialog icon={Trash2} eyebrow="Delete course" irreversible
      title={`Delete ${deleteTarget.code}?`}
      details={[['Course', `${deleteTarget.code} – ${deleteTarget.name}`], ['Credit hours', deleteTarget.creditHours]]}
      effects={[
        ['lost', 'Every offering of this course, in every term, with all its groups.'],
        ['lost', 'Its place in standard schedule templates, students’ schedules and drafts.'],
        ['lost', 'Its listing as a prerequisite of other courses.'],
        ['kept', 'Students’ academic history and grades for it.'],
      ]}
      cancelLabel="Keep course" confirmLabel="Delete course"
      onDismiss={() => setDeleteTarget(null)}
      onConfirm={() => { const target = deleteTarget; setDeleteTarget(null); void deleteCourse(target); }} />
  );

  if (isImporting) {
    return (
      <CourseImport
        onCancel={() => setIsImporting(false)}
        onSessionExpired={onSessionExpired}
        onImported={async (message) => {
          setIsImporting(false);
          await loadCourses();
          setNotice(message);
        }}
      />
    );
  }

  if (isViewing && !isCreating) {
    const course = detail?.course;
    return (
      <div className="admin-panel">
        <div className="admin-panel-heading">
          <h2>{course ? `${course.code} – ${course.name}` : 'Course details'}</h2>
          <Button variant="quiet" type="button" onClick={() => setIsViewing(false)}>
            Back to course catalogue
          </Button>
        </div>
        {notice && <p className="admin-notice" role="status">{notice}</p>}
        {isLoadingDetail && <p className="admin-empty page-loading-state" role="status">Loading course details…</p>}
        {detailError && <p className="form-error" role="alert">{detailError}</p>}
        {deleteError && <p className="form-error" role="alert">{deleteError}</p>}
        {course && (
          <>
            <div className="admin-form-actions detail-actions">
              <Button variant="primary" type="button" onClick={() => openForm(course)}>
                Edit course
              </Button>
              <Button variant="danger-outline" disabled={isDeleting}
                onClick={() => { setDeleteError(''); setDeleteTarget(course); }}>
                {isDeleting ? 'Deleting…' : 'Delete course'}
              </Button>
              {deleteDialog}
            </div>
            <dl className="detail-grid">
              <div><dt>Course code</dt><dd>{course.code}</dd></div>
              <div><dt>Course name</dt><dd>{course.name}</dd></div>
              <div><dt>Credit hours</dt><dd>{course.creditHours}</dd></div>
              <div><dt>Course type</dt><dd>{typeLabel(course.type)}</dd></div>
              <div><dt>Faculty / major</dt><dd>{course.faculty}</dd></div>
              <div><dt>Programmes</dt><dd>{(course.majors?.length ? course.majors : [course.faculty]).join(', ')}</dd></div>
              <div><dt>Recommended semester</dt><dd>{course.recommendedSemester}</dd></div>
              <div><dt>Offering seasons</dt><dd>{course.offeringSeasons.join(', ')}</dd></div>
            </dl>
            <div className="detail-lists">
              <section>
                <h3>Prerequisites</h3>
                {detail.prerequisiteCourses.length ? (
                  <ul>
                    {detail.prerequisiteCourses.map((item) => (
                      <li key={item.code}>
                        <Button variant="quiet" type="button"
                          onClick={() => openDetailsByCode(item.code)}>
                          {item.code}
                        </Button>{' '}
                        {item.name}
                      </li>
                    ))}
                  </ul>
                ) : <p className="admin-empty">None.</p>}
              </section>
              <section>
                <h3>Required by</h3>
                {detail.requiredBy.length ? (
                  <ul>
                    {detail.requiredBy.map((item) => (
                      <li key={item.code}>
                        <Button variant="quiet" type="button"
                          onClick={() => openDetailsByCode(item.code)}>
                          {item.code}
                        </Button>{' '}
                        {item.name}
                      </li>
                    ))}
                  </ul>
                ) : <p className="admin-empty">No other course lists this as a prerequisite.</p>}
              </section>
            </div>
          </>
        )}
      </div>
    );
  }

  if (isCreating) {
    const visiblePrerequisites = courses.filter((course) => {
      if (editingCourse && course._id === editingCourse._id) return false;
      const needle = prerequisiteFilter.trim().toLowerCase();
      return !needle || course.code.toLowerCase().includes(needle) || course.name.toLowerCase().includes(needle);
    });

    return (
      <div className="admin-panel">
        <div className="admin-panel-heading">
          <h2>{editingCourse ? `Edit ${editingCourse.code}` : 'New course'}</h2>
          <Button variant="quiet" type="button" onClick={() => setIsCreating(false)}>
            {editingCourse && !editFromList ? 'Cancel and go back to course details' : 'Cancel and go back to courses'}
          </Button>
        </div>
        <form className="admin-form" onSubmit={requestSave} noValidate>
          {confirmDialog}
          {formError && <p className="form-error" role="alert">{formError}</p>}
          <div className="admin-form-grid">
            <div className="admin-field">
              <label htmlFor="course-code">Course code</label>
              <input id="course-code" type="text" placeholder="CSEN 102" value={form.code}
                onChange={(e) => setField('code', e.target.value)} />
              {fieldErrors.code && <p className="field-error">{fieldErrors.code}</p>}
            </div>
            <div className="admin-field admin-field-wide">
              <label htmlFor="course-name">Course name</label>
              <input id="course-name" type="text" value={form.name}
                onChange={(e) => setField('name', e.target.value)} />
              {fieldErrors.name && <p className="field-error">{fieldErrors.name}</p>}
            </div>
            <div className="admin-field">
              <label htmlFor="course-credits">Credit hours</label>
              <input id="course-credits" type="number" min="2" max="12" step="1" value={form.creditHours}
                onChange={(e) => setField('creditHours', e.target.value)} />
              <small>Weekly lecture, tutorial and lab slots are assigned when creating an offering.</small>
              {fieldErrors.creditHours && <p className="field-error">{fieldErrors.creditHours}</p>}
            </div>
            <div className="admin-field">
              <label htmlFor="course-type">Course type</label>
              <Dropdown id="course-type" value={form.type} onChange={(e) => setField('type', e.target.value)}>
                {TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Dropdown>
              {fieldErrors.type && <p className="field-error">{fieldErrors.type}</p>}
            </div>
            <div className="admin-field">
              <label htmlFor="course-faculty">Faculty / major</label>
              <Dropdown id="course-faculty" value={form.faculty} onChange={(e) => setField('faculty', e.target.value)}>
                {FACULTIES.map((faculty) => <option key={faculty}>{faculty}</option>)}
              </Dropdown>
              {fieldErrors.faculty && <p className="field-error">{fieldErrors.faculty}</p>}
            </div>
            <fieldset className="admin-field season-field">
              <legend>Programmes</legend>
              <div className="season-options">
                {PROGRAMMES.map((major) => (
                  <label key={major}>
                    <input type="checkbox" checked={form.majors.includes(major)}
                      onChange={() => setField(
                        'majors',
                        form.majors.includes(major)
                          ? form.majors.filter((item) => item !== major)
                          : [...form.majors, major],
                      )} />
                    {major}
                  </label>
                ))}
              </div>
              <small>Majors whose study plan includes this course. Shared courses list both.</small>
              {fieldErrors.majors && <p className="field-error">{fieldErrors.majors}</p>}
            </fieldset>
            <div className="admin-field">
              <label htmlFor="course-semester">Recommended semester</label>
              <input id="course-semester" type="number" min="1" max="10" value={form.recommendedSemester}
                onChange={(e) => setField('recommendedSemester', e.target.value)} />
              {fieldErrors.recommendedSemester && <p className="field-error">{fieldErrors.recommendedSemester}</p>}
            </div>
            <fieldset className="admin-field season-field">
              <legend>Offering seasons</legend>
              <div className="season-options">
                {SEASONS.map((season) => (
                  <label key={season}>
                    <input type="checkbox" checked={form.offeringSeasons.includes(season)}
                      onChange={() => setField(
                        'offeringSeasons',
                        form.offeringSeasons.includes(season)
                          ? form.offeringSeasons.filter((item) => item !== season)
                          : [...form.offeringSeasons, season],
                      )} />
                    {season}
                  </label>
                ))}
              </div>
              {fieldErrors.offeringSeasons && <p className="field-error">{fieldErrors.offeringSeasons}</p>}
              {Number(form.recommendedSemester) >= 1 && !form.offeringSeasons.includes(semesterSeason(form.recommendedSemester)) && (
                <p className="field-warning">
                  Semester {form.recommendedSemester} is a {semesterSeason(form.recommendedSemester)} semester, but this course isn’t offered in {semesterSeason(form.recommendedSemester)}.
                  That’s fine for a course deliberately taught in another season; otherwise tick {semesterSeason(form.recommendedSemester)}.
                </p>
              )}
            </fieldset>
          </div>

          <fieldset className="prerequisite-picker">
            <legend>Prerequisites ({form.prerequisites.length} selected)</legend>
            {courses.length ? (
              <>
                <input type="search" placeholder="Search courses by code or name" aria-label="Search prerequisites"
                  value={prerequisiteFilter} onChange={(e) => setPrerequisiteFilter(e.target.value)} />
                <div className="prerequisite-list">
                  {visiblePrerequisites.map((course) => (
                    <label key={course._id}>
                      <input type="checkbox" checked={form.prerequisites.includes(course.code)}
                        onChange={() => togglePrerequisite(course.code)} />
                      <span><strong>{course.code}</strong> {course.name}</span>
                    </label>
                  ))}
                  {!visiblePrerequisites.length && <p className="admin-empty">No courses match your search.</p>}
                </div>
              </>
            ) : (
              <p className="admin-empty">No courses exist yet, so there is nothing to select.</p>
            )}
            {fieldErrors.prerequisites && <p className="field-error">{fieldErrors.prerequisites}</p>}
          </fieldset>

          <div className="admin-form-actions">
            <Button variant="primary" type="submit" disabled={isSaving}>
              {isSaving
                ? (editingCourse ? 'Saving…' : 'Creating…')
                : (editingCourse ? 'Save changes' : 'Create course')}
            </Button>
            <Button variant="quiet" type="button" onClick={() => setIsCreating(false)}>Cancel</Button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="admin-panel">
      <div className="admin-panel-heading">
        <h2>Course catalogue</h2>
        <div className="admin-heading-actions">
          <Button type="button"
            onClick={() => { setNotice(''); setIsImporting(true); }}>
            Import CSV
          </Button>
          <Button variant="primary" type="button" onClick={() => openForm()}>New course</Button>
        </div>
      </div>
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      {deleteError && <p className="form-error" role="alert">{deleteError}</p>}
      {deleteDialog}
      {loadError && (
        <p className="form-error" role="alert">
          {loadError} <Button type="button" onClick={loadCourses}>Try again</Button>
        </p>
      )}
      {isLoading ? (
        <LoadingState label="Loading courses" />
      ) : courses.length ? (
        <>
        <input className="admin-search" type="search" placeholder="Search by code or name"
          aria-label="Search the course catalogue" value={search}
          onChange={(e) => setSearch(e.target.value)} />
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>Type</th>
                <th>Faculty</th>
                <th>Semester</th>
                <th>Seasons</th>
                <th>Credits</th>
                <th scope="col" className="row-actions"><span className="visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {courses.filter((course) => {
                const needle = search.trim().toLowerCase();
                return !needle || course.code.toLowerCase().includes(needle)
                  || course.name.toLowerCase().includes(needle);
              }).map((course) => (
                <tr key={course._id}>
                  <th scope="row">
                    <Button variant="quiet" type="button" onClick={() => openDetails(course._id)}
                      aria-label={`View details of ${course.code}`}>
                      {course.code}
                    </Button>
                  </th>
                  <td>{course.name}</td>
                  <td>{typeLabel(course.type)}</td>
                  <td>{course.faculty}</td>
                  <td>{course.recommendedSemester}</td>
                  <td>{course.offeringSeasons.join(', ')}</td>
                  <td>{course.creditHours}</td>
                  <td className="row-actions">
                    <div className="table-actions">
                      <IconButton kind="edit" label={`Edit ${course.code}`} onClick={() => openForm(course, true)} />
                      <IconButton kind="delete" label={`Delete ${course.code}`} disabled={isDeleting}
                        busy={isDeleting && deleteTarget?._id === course._id}
                        onClick={() => { setDeleteError(''); setDeleteTarget(course); }} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      ) : (
        !loadError && <p className="admin-empty">The catalogue is empty. Use “New course” to add the first one.</p>
      )}
    </div>
  );
}
