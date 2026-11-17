import Dropdown from '../components/Dropdown.jsx';
import { Fragment, useEffect, useState } from 'react';
import LoadingState from '../components/LoadingState.jsx';

const MAJORS = ['CSEN', 'DMET'];

export default function CourseOfferingsPage() {
  const [offerings, setOfferings] = useState([]);
  const [courses, setCourses] = useState([]);
  const [terms, setTerms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedOfferingId, setSelectedOfferingId] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [publishingOfferingId, setPublishingOfferingId] = useState(null);
  const [isCreating, setIsCreating] = useState(false);
  const [sourceYear, setSourceYear] = useState('');
  const [sourceSeason, setSourceSeason] = useState('');
  const [targetTermId, setTargetTermId] = useState('');
  const [isDuplicating, setIsDuplicating] = useState(false);
  const [duplicationSummary, setDuplicationSummary] = useState(null);
  const [editingOfferingId, setEditingOfferingId] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [newOffering, setNewOffering] = useState({
    course: '', term: '', instructors: '', eligibleMajors: [], eligibleSemesters: '',
    lectureSlots: 0, tutorialSlots: 0, labSlots: 0,
    groups: [{ type: 'Lecture', groupNumber: 'L1', day: 'Sunday', startTime: '08:00', endTime: '10:00', room: 'H1', maxCapacity: 30 }]
  });
  const selectedCourse = courses.find(course => course._id === newOffering.course);
  // Eligible majors default to the programmes that include the course; an admin may narrow them.
  const selectOfferingCourse = (courseId) => {
    const picked = courses.find(course => course._id === courseId);
    const programmes = picked?.majors?.length ? picked.majors : picked ? [picked.faculty] : [];
    setNewOffering(current => ({
      ...current,
      course: courseId,
      eligibleMajors: current.eligibleMajors.length ? current.eligibleMajors : [...programmes],
    }));
  };
  const weeklySlotTotal = Number(newOffering.lectureSlots) + Number(newOffering.tutorialSlots) + Number(newOffering.labSlots);
  const requiredWeeklySlots = selectedCourse ? selectedCourse.creditHours / 2 : 0;
  const sourceYears = [...new Set(terms.map((term) => term.year))].sort((a, b) => b - a);

  function updateGroup(index, field, value) {
    setNewOffering(current => ({
      ...current,
      groups: current.groups.map((group, groupIndex) => groupIndex === index
        ? { ...group, [field]: value }
        : group),
    }));
  }

  function updateMeeting(index, meetingIndex, field, value) {
    setNewOffering(current => ({ ...current, groups: current.groups.map((group, i) => {
      if (i !== index) return group;
      const count = Number(current[`${group.type.toLowerCase()}Slots`]);
      const meetings = Array.from({ length: Math.max(count, 1) }, (_, n) => n === 0
        ? { day: group.day, startTime: group.startTime, endTime: group.endTime, room: group.room }
        : { day: 'Sunday', startTime: '', endTime: '', room: '', ...(group.meetings?.[n] || {}) });
      meetings[meetingIndex] = { ...meetings[meetingIndex], [field]: value };
      return { ...group, meetings };
    }) }));
  }

  function additionalMeetings(group, index) {
    const count = Number(newOffering[`${group.type.toLowerCase()}Slots`]);
    return Array.from({ length: Math.max(0, count - 1) }, (_, n) => {
      const number = n + 1;
      const meeting = group.meetings?.[number] || { day: 'Sunday', startTime: '', endTime: '', room: '' };
      return <fieldset key={number}><legend>Weekly meeting {number + 1}</legend>
        <label>Day<Dropdown value={meeting.day} onChange={e => updateMeeting(index, number, 'day', e.target.value)}>
          {['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map(day => <option key={day}>{day}</option>)}
        </Dropdown></label>
        <label>Start time<input type="time" value={meeting.startTime} onChange={e => updateMeeting(index, number, 'startTime', e.target.value)} required /></label>
        <label>End time<input type="time" value={meeting.endTime} onChange={e => updateMeeting(index, number, 'endTime', e.target.value)} required /></label>
        <label>Location<input value={meeting.room} onChange={e => updateMeeting(index, number, 'room', e.target.value)} required /></label>
      </fieldset>;
    });
  }

  function addGroup() {
    const type = 'Lecture';
    const prefix = type === 'Lecture' ? 'L' : type === 'Tutorial' ? 'T' : 'B';
    const existingNumbers = new Set(newOffering.groups
      .filter(group => group.type === type)
      .map(group => group.groupNumber.toLowerCase()));
    let number = 1;
    while (existingNumbers.has(`${prefix.toLowerCase()}${number}`)) number += 1;
    setNewOffering(current => ({
      ...current,
      groups: [...current.groups, {
        type, groupNumber: `${prefix}${number}`, day: 'Sunday',
        startTime: '08:00', endTime: '10:00', room: '', maxCapacity: 30,
      }],
    }));
  }

  function removeGroup(index) {
    setNewOffering(current => ({
      ...current,
      groups: current.groups.filter((_, groupIndex) => groupIndex !== index),
    }));
  }

  async function duplicateOfferings(event) {
    event.preventDefault();
    setError('');
    setDuplicationSummary(null);
    setIsDuplicating(true);
    try {
      const response = await fetch('/api/course-offerings/duplicate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ sourceYear: Number(sourceYear), sourceSeason, targetTermId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Course offerings could not be duplicated.');
      setOfferings((current) => [...current, ...result.created]);
      setDuplicationSummary(result);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setIsDuplicating(false);
    }
  }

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

  function startCreate() {
    setSelectedOfferingId(null);
    setEditingOfferingId(null);
    setNewOffering({
      course: '', term: '', instructors: '', eligibleMajors: [], eligibleSemesters: '',
      lectureSlots: 0, tutorialSlots: 0, labSlots: 0,
      groups: [{ type: 'Lecture', groupNumber: 'L1', day: 'Sunday', startTime: '08:00', endTime: '10:00', room: 'H1', maxCapacity: 30 }],
    });
    setError('');
    setIsCreating(true);
  }

  function startEdit(offering) {
    setSelectedOfferingId(offering._id);
    setEditingOfferingId(offering._id);
    setNewOffering({
      course: offering.course?._id ?? offering.course,
      term: offering.term?._id ?? offering.term,
      instructors: (offering.instructors ?? []).join(', '),
      eligibleMajors: [...(offering.eligibleMajors ?? [])],
      eligibleSemesters: (offering.eligibleSemesters ?? []).join(', '),
      lectureSlots: offering.lectureSlots,
      tutorialSlots: offering.tutorialSlots,
      labSlots: offering.labSlots,
      groups: (offering.groups ?? []).map(({ type, groupNumber, day, startTime, endTime, room, maxCapacity, meetings }) => ({
        type, groupNumber, day, startTime, endTime, room, maxCapacity, meetings,
      })),
    });
    setError('');
    setIsCreating(true);
  }

  const handleSaveOffering = async (e) => {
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
      groups: newOffering.groups.map(group => ({ ...group, meetings: Array.from({ length: Math.max(1, Number(newOffering[`${group.type.toLowerCase()}Slots`])) }, (_, n) => n === 0
        ? { day: group.day, startTime: group.startTime, endTime: group.endTime, room: group.room }
        : group.meetings?.[n] || { day: 'Sunday', startTime: '', endTime: '', room: '' }) })),
    };

    try {
      setIsSaving(true);
      const res = await fetch(editingOfferingId
        ? `/api/course-offerings/${editingOfferingId}`
        : '/api/course-offerings', {
        method: editingOfferingId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Failed to ${editingOfferingId ? 'update' : 'create'} offering`);
      const savedOffering = {
        ...data,
        course: selectedCourse,
        term: terms.find(term => term._id === newOffering.term),
      };
      setOfferings(current => editingOfferingId
        ? current.map(offering => offering._id === editingOfferingId ? savedOffering : offering)
        : [...current, savedOffering]);
      setEditingOfferingId(null);
      setIsCreating(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (id) => {
    setIsDeleting(true);
    setError('');
    try {
      const res = await fetch(`/api/course-offerings/${id}`, { method: 'DELETE', credentials: 'include' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete');
      setOfferings(current => current.filter(o => o._id !== id));
      if (selectedOfferingId === id) setSelectedOfferingId(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsDeleting(false);
    }
  };

  const togglePublication = async (offering) => {
    setPublishingOfferingId(offering._id);
    setError('');
    try {
      const response = await fetch(`/api/course-offerings/${offering._id}/publish`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ isPublished: !offering.isPublished }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'The offering publication status could not be changed.');
      setOfferings((current) => current.map((item) => item._id === offering._id
        ? { ...item, isPublished: result.offering.isPublished }
        : item));
    } catch (err) {
      setError(err.message);
    } finally {
      setPublishingOfferingId(null);
    }
  };

  const offeringForm = (
    <form className="admin-form offering-form" onSubmit={handleSaveOffering}>
      <h3>{editingOfferingId ? 'Edit course offering' : 'Create course offering'}</h3>
      <div className="admin-field offering-course-field">
        <label htmlFor="offering-course">Course</label>
        <Dropdown id="offering-course" value={newOffering.course} onChange={e => selectOfferingCourse(e.target.value)} required>
          <option value="">Select Course</option>
          {courses.length === 0 && <option disabled>No courses found in database</option>}
          {courses.map(c => <option key={c._id} value={c._id}>{c.code} - {c.name} ({c.creditHours} credits)</option>)}
        </Dropdown>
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
          <Dropdown id="offering-term" value={newOffering.term} onChange={e => setNewOffering({...newOffering, term: e.target.value})} required>
            <option value="">Select Term</option>
            {terms.length === 0 && <option disabled>No terms found in database</option>}
            {terms.map(t => <option key={t._id} value={t._id}>{t.season} {t.year}</option>)}
          </Dropdown>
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
      <section className="offering-groups" aria-labelledby="offering-groups-heading">
        <div className="offering-groups-heading">
          <div>
            <h4 id="offering-groups-heading">Lecture, tutorial and lab groups</h4>
            <p>Set a meeting time, room and capacity for each group. Assigned students start at 0.</p>
          </div>
          <div className="offering-group-add-actions">
            <button type="button" className="admin-secondary-button" onClick={addGroup}>Add group</button>
          </div>
        </div>
        <div className="offering-group-list">
          {newOffering.groups.map((group, index) => (
            <fieldset className="offering-group-card" key={`${group.type}-${index}`}>
              <legend>{group.type} group</legend>
              <div className="offering-group-fields">
                <div className="admin-field">
                  <label htmlFor={`offering-group-type-${index}`}>Type</label>
                  <Dropdown id={`offering-group-type-${index}`} value={group.type} onChange={e => updateGroup(index, 'type', e.target.value)}>
                    {['Lecture', 'Tutorial', 'Lab'].map(type => <option key={type}>{type}</option>)}
                  </Dropdown>
                </div>
                <div className="admin-field">
                  <label htmlFor={`offering-group-number-${index}`}>Group number</label>
                  <input id={`offering-group-number-${index}`} value={group.groupNumber} onChange={e => updateGroup(index, 'groupNumber', e.target.value)} required maxLength="30" />
                </div>
                <div className="admin-field">
                  <label htmlFor={`offering-group-day-${index}`}>Day</label>
                  <Dropdown id={`offering-group-day-${index}`} value={group.day} onChange={e => updateGroup(index, 'day', e.target.value)}>
                    {['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map(day => <option key={day}>{day}</option>)}
                  </Dropdown>
                </div>
                <div className="admin-field">
                  <label htmlFor={`offering-group-start-${index}`}>Start time</label>
                  <input id={`offering-group-start-${index}`} type="time" value={group.startTime} onChange={e => updateGroup(index, 'startTime', e.target.value)} required />
                </div>
                <div className="admin-field">
                  <label htmlFor={`offering-group-end-${index}`}>End time</label>
                  <input id={`offering-group-end-${index}`} type="time" value={group.endTime} onChange={e => updateGroup(index, 'endTime', e.target.value)} required />
                </div>
                <div className="admin-field">
                  <label htmlFor={`offering-group-room-${index}`}>Room</label>
                  <input id={`offering-group-room-${index}`} value={group.room} onChange={e => updateGroup(index, 'room', e.target.value)} required />
                </div>
                <div className="admin-field">
                  <label htmlFor={`offering-group-capacity-${index}`}>Maximum capacity</label>
                  <input id={`offering-group-capacity-${index}`} type="number" min="1" value={group.maxCapacity} onChange={e => updateGroup(index, 'maxCapacity', e.target.value)} required />
                </div>
              </div>
              {additionalMeetings(group, index)}
              <button type="button" className="table-action table-action-danger" onClick={() => removeGroup(index)}>Remove group</button>
            </fieldset>
          ))}
        </div>
      </section>
      <div className="admin-form-actions">
        <button type="submit" className="submit-button" disabled={isSaving}>
          {isSaving ? 'Saving…' : editingOfferingId ? 'Save changes' : 'Create offering'}
        </button>
      </div>
    </form>
  );

  if (loading) return <LoadingState label="Loading offerings" />;

  return (
    <div className="course-offerings-page">
      <div className="admin-panel-heading">
        <h2>Course offerings</h2>
        <button type="button" className="submit-button admin-add-button" onClick={isCreating ? () => {
          setIsCreating(false);
          setEditingOfferingId(null);
          setError('');
        } : startCreate}>
          {isCreating ? 'Cancel' : 'Create New Offering'}
        </button>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}

      <form className="offering-duplication-panel" onSubmit={duplicateOfferings}>
        <div>
          <h3>Duplicate course offerings</h3>
          <p>Copy an earlier term into an existing target term as unpublished drafts. Existing target offerings are skipped.</p>
        </div>
        <div className="offering-duplication-fields">
          <label className="admin-field">Source academic year
            <Dropdown value={sourceYear} onChange={(event) => setSourceYear(event.target.value)} required>
              <option value="">Select year</option>
              {sourceYears.map((year) => <option key={year} value={year}>{year}</option>)}
            </Dropdown>
          </label>
          <label className="admin-field">Source season
            <Dropdown value={sourceSeason} onChange={(event) => setSourceSeason(event.target.value)} required>
              <option value="">Select season</option>
              {['Winter', 'Spring', 'Summer'].map((season) => <option key={season}>{season}</option>)}
            </Dropdown>
          </label>
          <label className="admin-field">Target academic term
            <Dropdown value={targetTermId} onChange={(event) => setTargetTermId(event.target.value)} required>
              <option value="">Select target term</option>
              {terms.map((term) => <option key={term._id} value={term._id}>{term.season} {term.year}</option>)}
            </Dropdown>
          </label>
          <button type="submit" className="admin-secondary-button" disabled={isDuplicating}>
            {isDuplicating ? 'Duplicating…' : 'Duplicate offerings'}
          </button>
        </div>
        {duplicationSummary && <div className="offering-duplication-summary" role="status">
          <strong>Copied {duplicationSummary.created.length} offering(s); skipped {duplicationSummary.skipped.length} existing offering(s).</strong>
          {duplicationSummary.skipped.length > 0 && <p>Skipped: {duplicationSummary.skipped.join(', ')}</p>}
          {duplicationSummary.created.some((offering) => offering.conflictFlags?.length > 0) && <p>Review room or instructor conflicts on the copied drafts before publishing.</p>}
        </div>}
      </form>

      {isCreating && !editingOfferingId && offeringForm}
      {/*
       * The edit form is rendered in the selected offering's expanded row below.
       * Keeping creation here avoids moving the page when creating a new offering.
       */}
      {false && (
        <form className="admin-form offering-form" onSubmit={handleSaveOffering}>
          <h3>{editingOfferingId ? 'Edit course offering' : 'Create course offering'}</h3>
          <div className="admin-field offering-course-field">
            <label htmlFor="offering-course">Course</label>
            <Dropdown id="offering-course" value={newOffering.course} onChange={e => selectOfferingCourse(e.target.value)} required>
              <option value="">Select Course</option>
              {courses.length === 0 && <option disabled>No courses found in database</option>}
              {courses.map(c => <option key={c._id} value={c._id}>{c.code} - {c.name} ({c.creditHours} credits)</option>)}
            </Dropdown>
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
              <Dropdown id="offering-term" value={newOffering.term} onChange={e => setNewOffering({...newOffering, term: e.target.value})} required>
                <option value="">Select Term</option>
                {terms.length === 0 && <option disabled>No terms found in database</option>}
                {terms.map(t => <option key={t._id} value={t._id}>{t.season} {t.year}</option>)}
              </Dropdown>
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
          <section className="offering-groups" aria-labelledby="offering-groups-heading">
            <div className="offering-groups-heading">
              <div>
                <h4 id="offering-groups-heading">Lecture, tutorial and lab groups</h4>
                <p>Set a meeting time, room and capacity for each group. Assigned students start at 0.</p>
              </div>
              <div className="offering-group-add-actions">
                <button type="button" className="admin-secondary-button" onClick={addGroup}>Add group</button>
              </div>
            </div>
            <div className="offering-group-list">
              {newOffering.groups.map((group, index) => (
                <fieldset className="offering-group-card" key={`${group.type}-${index}`}>
                  <legend>{group.type} group</legend>
                  <div className="offering-group-fields">
                    <div className="admin-field">
                      <label htmlFor={`offering-group-type-${index}`}>Type</label>
                      <Dropdown id={`offering-group-type-${index}`} value={group.type}
                        onChange={e => updateGroup(index, 'type', e.target.value)}>
                        {['Lecture', 'Tutorial', 'Lab'].map(type => <option key={type}>{type}</option>)}
                      </Dropdown>
                    </div>
                    <div className="admin-field">
                      <label htmlFor={`offering-group-number-${index}`}>Group number</label>
                      <input id={`offering-group-number-${index}`} value={group.groupNumber}
                        onChange={e => updateGroup(index, 'groupNumber', e.target.value)} required maxLength="30" />
                    </div>
                    <div className="admin-field">
                      <label htmlFor={`offering-group-day-${index}`}>Day</label>
                      <Dropdown id={`offering-group-day-${index}`} value={group.day}
                        onChange={e => updateGroup(index, 'day', e.target.value)}>
                        {['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
                          .map(day => <option key={day}>{day}</option>)}
                      </Dropdown>
                    </div>
                    <div className="admin-field">
                      <label htmlFor={`offering-group-start-${index}`}>Start time</label>
                      <input id={`offering-group-start-${index}`} type="time" value={group.startTime}
                        onChange={e => updateGroup(index, 'startTime', e.target.value)} required />
                    </div>
                    <div className="admin-field">
                      <label htmlFor={`offering-group-end-${index}`}>End time</label>
                      <input id={`offering-group-end-${index}`} type="time" value={group.endTime}
                        onChange={e => updateGroup(index, 'endTime', e.target.value)} required />
                    </div>
                    <div className="admin-field">
                      <label htmlFor={`offering-group-room-${index}`}>Room</label>
                      <input id={`offering-group-room-${index}`} value={group.room}
                        onChange={e => updateGroup(index, 'room', e.target.value)} required maxLength="100" />
                    </div>
                    <div className="admin-field">
                      <label htmlFor={`offering-group-capacity-${index}`}>Maximum capacity</label>
                      <input id={`offering-group-capacity-${index}`} type="number" min="1" step="1"
                        value={group.maxCapacity} onChange={e => updateGroup(index, 'maxCapacity', e.target.value)} required />
                    </div>
                    <div className="offering-group-counts">
                      <span>Assigned students</span><strong>0</strong>
                      <span>Remaining capacity</span><strong>{Number(group.maxCapacity) || 0}</strong>
                    </div>
                  </div>
                  {additionalMeetings(group, index)}
                  <button type="button" className="table-action table-action-danger"
                    onClick={() => removeGroup(index)} disabled={newOffering.groups.length === 1}>
                    Remove group
                  </button>
                </fieldset>
              ))}
            </div>
          </section>
          <div className="admin-form-actions">
            <button type="submit" className="submit-button" disabled={isSaving}>
              {isSaving ? 'Saving…' : editingOfferingId ? 'Save changes' : 'Create offering'}
            </button>
          </div>
        </form>
      )}

      <div className="admin-table-wrap">
      <table className="admin-table">
        <thead>
          <tr>
            <th>Course</th>
            <th>Term</th>
            <th>Publication</th>
            <th>Weekly sessions</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {offerings.map(off => (
            <Fragment key={off._id}>
            <tr className={selectedOfferingId === off._id || editingOfferingId === off._id ? 'offering-row-expanded' : ''}>
              <td>
                <button type="button" className="link-button offering-course-link"
                  onClick={() => {
                    setEditingOfferingId(null);
                    setIsCreating(false);
                    setSelectedOfferingId(selectedOfferingId === off._id ? null : off._id);
                  }}
                  aria-label={`View details for ${off.course?.code} in ${off.term?.season} ${off.term?.year}`}>
                  {off.course?.code} - {off.course?.name}
                </button>
              </td>
              <td>{off.term?.season} {off.term?.year}</td>
              <td>
                <span className={`status-badge ${off.isPublished ? 'is-published' : 'is-draft'}`}>
                  {off.isPublished ? 'Published' : 'Unpublished'}
                </span>
              </td>
              <td>
                <div>{off.lectureSlots} lecture · {off.tutorialSlots} tutorial · {off.labSlots} lab</div>
                <small>{off.groups?.length || 0} groups</small>
              </td>
              <td>
                <div className="table-actions">
                <button type="button" className="table-action" onClick={() => {
                  setSelectedOfferingId(null);
                  startEdit(off);
                }}>
                  Edit
                </button>
                <button type="button" className="table-action" onClick={() => togglePublication(off)}
                  disabled={publishingOfferingId === off._id}>
                  {publishingOfferingId === off._id ? 'Updating…' : off.isPublished ? 'Unpublish' : 'Publish'}
                </button>
                <button type="button" className="table-action table-action-danger"
                  onClick={() => handleDelete(off._id)} disabled={isDeleting || publishingOfferingId === off._id}>
                  Delete
                </button>
                </div>
              </td>
            </tr>
            {selectedOfferingId === off._id && (
              <tr className="offering-expanded-row">
                <td colSpan="5">
                  {editingOfferingId === off._id && offeringForm}
                  <section className="offering-detail-panel" aria-labelledby={`offering-detail-heading-${off._id}`}>
                    <div className="offering-detail-heading">
                      <h3 id={`offering-detail-heading-${off._id}`}>
                        {off.course?.code} — {off.course?.name}
                      </h3>
                      <button type="button" className="text-button" onClick={() => setSelectedOfferingId(null)}>
                        Close details
                      </button>
                    </div>
                    <dl className="detail-grid offering-detail-grid">
                      <div><dt>Term</dt><dd>{off.term?.season} {off.term?.year}</dd></div>
                      <div><dt>Credit hours</dt><dd>{off.course?.creditHours}</dd></div>
                      <div><dt>Publication status</dt><dd>{off.isPublished ? 'Published' : 'Unpublished'}</dd></div>
                      <div><dt>Eligible majors</dt><dd>{off.eligibleMajors?.join(', ') || '—'}</dd></div>
                      <div><dt>Eligible semesters</dt><dd>{off.eligibleSemesters?.join(', ') || '—'}</dd></div>
                      <div><dt>Weekly allocation</dt><dd>{off.lectureSlots} lectures · {off.tutorialSlots} tutorials · {off.labSlots} labs</dd></div>
                      <div className="offering-detail-wide"><dt>Instructor emails</dt><dd>{off.instructors?.length ? off.instructors.join(', ') : '—'}</dd></div>
                      <div><dt>Created</dt><dd>{off.createdAt ? new Date(off.createdAt).toLocaleString() : '—'}</dd></div>
                      <div><dt>Last updated</dt><dd>{off.updatedAt ? new Date(off.updatedAt).toLocaleString() : '—'}</dd></div>
                    </dl>
                    <h4>Groups</h4>
                    {off.groups?.length ? (
                      <div className="admin-table-wrap">
                        <table className="admin-table">
                          <thead><tr><th>Type</th><th>Group</th><th>Day</th><th>Time</th><th>Room</th><th>Max capacity</th><th>Assigned</th><th>Remaining</th></tr></thead>
                          <tbody>{off.groups.map((group, index) => (
                            <tr key={`${group.type}-${group.groupNumber}-${index}`}>
                              <td>{group.type}</td><td>{group.groupNumber}</td><td colSpan="3">{(group.meetings?.length ? group.meetings : [group]).map((m, n) => <div key={n}>{m.day} · {m.startTime}–{m.endTime} · {m.room}</div>)}</td><td>{group.maxCapacity}</td><td>{group.assignedCount}</td><td>{group.remainingCapacity}</td>
                            </tr>
                          ))}</tbody>
                        </table>
                      </div>
                    ) : <p className="admin-empty">No groups have been added to this offering.</p>}
                  </section>
                </td>
              </tr>
            )}
            </Fragment>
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
