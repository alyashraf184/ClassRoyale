import useNavigationState from '../hooks/useNavigationState.js';
import { withReason, responseErrorMessage } from '../utils/apiErrors.js';
import { isOnCycle } from '../utils/semester.js';
import { useConfirm } from '../components/ConfirmDialog.jsx';
import { CloudUpload, Copy, EyeOff, Trash2 } from 'lucide-react';
import Button from '../components/Button.jsx';
import IconButton from '../components/IconButton.jsx';
import Dropdown from '../components/Dropdown.jsx';
import { Fragment, useEffect, useRef, useState } from 'react';
import LoadingState from '../components/LoadingState.jsx';
import { TEACHING_SLOTS } from '../swaps/ScheduleGrid.jsx';

const MAJORS = ['CSEN', 'DMET'];
const SEMESTERS = Array.from({ length: 10 }, (_, index) => index + 1);
// Same order as the timetable: the GUC week starts on Saturday.
const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const [FIRST_SLOT_START, FIRST_SLOT_END] = TEACHING_SLOTS[0];
const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th'];
const newMeeting = () => ({ day: 'Saturday', startTime: FIRST_SLOT_START, endTime: FIRST_SLOT_END, room: '' });
const slotIndexOf = (start, end) => TEACHING_SLOTS.findIndex(([slotStart, slotEnd]) => slotStart === start && slotEnd === end);

// The lowest group number not yet used by groups of that type ("1", "2", …).
function nextGroupNumber(groups, type) {
  const used = new Set(groups.filter((group) => group.type === type).map((group) => String(group.groupNumber).trim()));
  let number = 1;
  while (used.has(String(number))) number += 1;
  return String(number);
}

// One of the five teaching slots, or a custom start and end time.
function SlotPicker({ id, startTime, endTime, onChange }) {
  const matched = slotIndexOf(startTime, endTime);
  const [custom, setCustom] = useState(matched < 0);
  const value = custom || matched < 0 ? 'custom' : String(matched);
  return (
    <>
      <div className="admin-field">
        <label htmlFor={id}>Slot</label>
        <Dropdown id={id} value={value} onChange={(event) => {
          if (event.target.value === 'custom') { setCustom(true); return; }
          setCustom(false);
          const [start, end] = TEACHING_SLOTS[Number(event.target.value)];
          onChange(start, end);
        }}>
          {TEACHING_SLOTS.map(([start, end], index) => (
            <option key={start} value={String(index)}>{ORDINALS[index]} slot ({start}–{end})</option>
          ))}
          <option value="custom">Custom time</option>
        </Dropdown>
      </div>
      {value === 'custom' && (
        <>
          <div className="admin-field">
            <label htmlFor={`${id}-start`}>Start time</label>
            <input id={`${id}-start`} type="time" value={startTime} required onChange={(event) => onChange(event.target.value, endTime)} />
          </div>
          <div className="admin-field">
            <label htmlFor={`${id}-end`}>End time</label>
            <input id={`${id}-end`} type="time" value={endTime} required onChange={(event) => onChange(startTime, event.target.value)} />
          </div>
        </>
      )}
    </>
  );
}

export default function CourseOfferingsPage() {
  const [offerings, setOfferings] = useState([]);
  const [courses, setCourses] = useState([]);
  const [terms, setTerms] = useState([]);
  const [loading, setLoading] = useState(true);
  // Errors show next to what caused them: the offering form's beside its save button, duplication's
  // in its panel, and list actions' (publish, delete) above the list. Each scrolls into view.
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [duplicateError, setDuplicateError] = useState('');
  const errorRef = useRef(null);
  const formErrorRef = useRef(null);
  const duplicateErrorRef = useRef(null);
  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [error]);
  useEffect(() => { if (formError) formErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [formError]);
  useEffect(() => { if (duplicateError) duplicateErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [duplicateError]);
  const [selectedOfferingId, setSelectedOfferingId] = useNavigationState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirmDialog, askConfirm] = useConfirm();
  const [publishingOfferingId, setPublishingOfferingId] = useState(null);
  const [isCreating, setIsCreating] = useNavigationState(false);
  const [sourceYear, setSourceYear] = useState('');
  const [sourceSeason, setSourceSeason] = useState('');
  // Academic terms links here as #/course-offerings/copy-into/<term id> to open the copy form for
  // that term; the address is read once and then reset so a refresh does not reopen it.
  const [initialCopyTarget] = useState(() => window.location.hash.match(/^#\/course-offerings\/copy-into\/([a-f0-9]{24})$/)?.[1] ?? null);
  const [showDuplicate, setShowDuplicate] = useState(Boolean(initialCopyTarget));
  const [targetTermId, setTargetTermId] = useState(initialCopyTarget ?? '');
  useEffect(() => {
    if (initialCopyTarget) window.history.replaceState(null, '', '#/course-offerings');
  }, [initialCopyTarget]);
  const [isDuplicating, setIsDuplicating] = useState(false);
  const [duplicationSummary, setDuplicationSummary] = useState(null);
  const [editingOfferingId, setEditingOfferingId] = useNavigationState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [instructorOptions, setInstructorOptions] = useState([]);
  // List filters: the term shown (null until a default is picked), a course search and a status.
  const [termFilter, setTermFilter] = useState(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [notice, setNotice] = useState('');
  const [isBulkPublishing, setIsBulkPublishing] = useState(false);
  const [prefillNote, setPrefillNote] = useState('');
  const [newOffering, setNewOffering] = useState({
    course: '', term: '', instructors: [], eligibleMajors: [], eligibleSemesters: [],
    lectureSlots: 0, tutorialSlots: 0, labSlots: 0,
    groups: [{ type: 'Lecture', groupNumber: '1', ...newMeeting(), maxCapacity: 30 }]
  });
  const selectedCourse = courses.find(course => course._id === newOffering.course);
  // Eligible majors default to the programmes that include the course; an admin may narrow them.
  const selectOfferingCourse = (courseId) => {
    const picked = courses.find(course => course._id === courseId);
    const programmes = picked?.majors?.length ? picked.majors : picked ? [picked.faculty] : [];
    const recommended = Number(picked?.recommendedSemester);
    const termStart = (offering) => new Date(terms.find((term) => term._id === (offering.term?._id ?? offering.term))?.termStart ?? 0);
    const previous = editingOfferingId ? null : offerings
      .filter((offering) => (offering.course?._id ?? offering.course) === courseId)
      .sort((a, b) => termStart(b) - termStart(a))[0];
    setPrefillNote(previous ? `Weekly sessions copied from the ${previous.term?.season} ${previous.term?.year} offering; change them if needed.` : '');
    setNewOffering(current => ({
      ...current,
      course: courseId,
      eligibleMajors: current.eligibleMajors.length ? current.eligibleMajors : [...programmes],
      eligibleSemesters: current.eligibleSemesters.length || !recommended ? current.eligibleSemesters : [recommended],
      ...(previous ? { lectureSlots: previous.lectureSlots, tutorialSlots: previous.tutorialSlots, labSlots: previous.labSlots } : {}),
    }));
  };
  const selectedTerm = terms.find(term => term._id === newOffering.term);
  // Why a course can't be picked for the selected term (wrong season, or already offered there).
  const courseUnavailable = (course) => {
    if (!selectedTerm) return '';
    if (course.offeringSeasons && !course.offeringSeasons.includes(selectedTerm.season)) return `not offered in ${selectedTerm.season}`;
    const taken = offerings.some((offering) => offering._id !== editingOfferingId
      && (offering.course?._id ?? offering.course) === course._id && (offering.term?._id ?? offering.term) === selectedTerm._id);
    return taken ? `already offered in ${selectedTerm.season} ${selectedTerm.year}` : '';
  };
  // Winter terms run odd semesters and Spring terms even ones; Summer retakes are open to all.
  const splitByCycle = Boolean(selectedTerm) && selectedTerm.season !== 'Summer';
  const onCycleSemesters = splitByCycle ? SEMESTERS.filter((semester) => isOnCycle(selectedTerm.season, semester)) : SEMESTERS;
  const offCycleSemesters = splitByCycle ? SEMESTERS.filter((semester) => !isOnCycle(selectedTerm.season, semester)) : [];
  const offCycleChosen = newOffering.eligibleSemesters.filter((semester) => offCycleSemesters.includes(semester));
  const toggleSemester = (semester, checked) => setNewOffering(current => ({
    ...current,
    eligibleSemesters: checked
      ? [...current.eligibleSemesters, semester].sort((a, b) => a - b)
      : current.eligibleSemesters.filter(value => value !== semester),
  }));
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
        : { ...newMeeting(), ...(group.meetings?.[n] || {}) });
      meetings[meetingIndex] = { ...meetings[meetingIndex], [field]: value };
      return { ...group, meetings };
    }) }));
  }

  // Every group meets as many times a week as its type is allocated (e.g. 2 tutorials = each
  // tutorial group has 2 sessions). Session 1 is stored on the group itself, the rest in meetings.
  const sessionCount = (group) => Math.max(1, Number(newOffering[`${group.type.toLowerCase()}Slots`]) || 0);
  const sessionsOf = (group) => Array.from({ length: sessionCount(group) }, (_, n) => n === 0
    ? { day: group.day, startTime: group.startTime, endTime: group.endTime, room: group.room }
    : group.meetings?.[n] || newMeeting());
  const sessionComplete = (session) => Boolean(session.day && session.startTime && session.endTime
    && session.startTime < session.endTime && String(session.room).trim());
  const groupName = (group) => `${group.type} group ${String(group.groupNumber).trim() || '(no number)'}`;

  function setSession(index, n, changes) {
    if (n === 0) {
      setNewOffering(current => ({ ...current, groups: current.groups.map((item, i) => i === index ? { ...item, ...changes } : item) }));
      return;
    }
    for (const [field, value] of Object.entries(changes)) updateMeeting(index, n, field, value);
  }

  function groupSessions(group, index) {
    const sessions = sessionsOf(group);
    const done = sessions.filter(sessionComplete).length;
    return (
      <div className="offering-group-sessions">
        <p className={`offering-group-session-count${done === sessions.length ? ' is-complete' : ''}`}>
          Weekly sessions: {done} of {sessions.length} set
        </p>
        {sessions.map((session, n) => (
          // A plain group rather than a nested fieldset: Chromium can leave stray lines when it
          // paints a fieldset inside another fieldset with a background.
          <div className="offering-group-session" key={n} role="group" aria-labelledby={`offering-group-${index}-session-${n}-title`}>
            <p className="offering-group-session-title" id={`offering-group-${index}-session-${n}-title`}>
              Session {n + 1}{sessions.length > 1 ? ` of ${sessions.length}` : ''}
            </p>
            <div className="offering-group-fields">
              <div className="admin-field">
                <label htmlFor={`offering-group-${index}-session-${n}-day`}>Day</label>
                <Dropdown id={`offering-group-${index}-session-${n}-day`} value={session.day} onChange={e => setSession(index, n, { day: e.target.value })}>
                  {DAYS.map(day => <option key={day}>{day}</option>)}
                </Dropdown>
              </div>
              <SlotPicker id={`offering-group-${index}-session-${n}-slot`} startTime={session.startTime} endTime={session.endTime}
                onChange={(startTime, endTime) => setSession(index, n, { startTime, endTime })} />
              <div className="admin-field">
                <label htmlFor={`offering-group-${index}-session-${n}-room`}>Location</label>
                <input id={`offering-group-${index}-session-${n}-room`} value={session.room} onChange={e => setSession(index, n, { room: e.target.value })} required />
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  }

  const GROUP_TYPES = ['Lecture', 'Tutorial', 'Lab'];
  const allocatedTypes = GROUP_TYPES.filter(type => Number(newOffering[`${type.toLowerCase()}Slots`]) > 0);
  const unallocatedGroup = newOffering.groups.find(group => !allocatedTypes.includes(group.type));

  function addGroup() {
    // A type that has no group yet comes first, otherwise another group of the first allocated type.
    const type = allocatedTypes.find(item => !newOffering.groups.some(group => group.type === item)) ?? allocatedTypes[0];
    if (!type) return;
    setNewOffering(current => ({
      ...current,
      groups: [...current.groups, {
        type, groupNumber: nextGroupNumber(current.groups, type), ...newMeeting(), maxCapacity: 30,
      }],
    }));
  }

  function duplicateGroup(index) {
    setNewOffering(current => {
      const source = current.groups[index];
      const copy = {
        ...source,
        groupNumber: nextGroupNumber(current.groups, source.type),
        meetings: source.meetings?.map((meeting) => ({ ...meeting })),
      };
      return { ...current, groups: [...current.groups.slice(0, index + 1), copy, ...current.groups.slice(index + 1)] };
    });
  }

  function removeGroup(index) {
    setNewOffering(current => ({
      ...current,
      groups: current.groups.filter((_, groupIndex) => groupIndex !== index),
    }));
  }

  // Shows what duplicating will copy and skip before anything is created.
  function requestDuplicate(event) {
    event.preventDefault();
    const target = terms.find((term) => term._id === targetTermId);
    const courseIdOf = (offering) => offering.course?._id ?? offering.course;
    const source = offerings.filter((offering) => String(offering.term?.year) === String(sourceYear) && offering.term?.season === sourceSeason);
    const existing = new Set(offerings.filter((offering) => (offering.term?._id ?? offering.term) === targetTermId).map(courseIdOf));
    const seasonsOf = (offering) => courses.find((course) => course._id === courseIdOf(offering))?.offeringSeasons;
    const alreadyThere = source.filter((offering) => existing.has(courseIdOf(offering))).length;
    const offSeason = source.filter((offering) => !existing.has(courseIdOf(offering))
      && target && seasonsOf(offering) && !seasonsOf(offering).includes(target.season)).length;
    const targetName = target ? `${target.season} ${target.year}` : 'the target term';
    askConfirm({
      tone: 'caution', icon: Copy, eyebrow: 'Duplicate offerings',
      title: `Copy ${sourceSeason} ${sourceYear} offerings into ${targetName}?`,
      details: [
        ['From', `${sourceSeason} ${sourceYear} · ${source.length} offering${source.length === 1 ? '' : 's'}`],
        ['Into', targetName],
        ['Will be copied', source.length - alreadyThere - offSeason],
        ['Skipped', `${alreadyThere} already in ${targetName} · ${offSeason} not offered in ${target?.season ?? 'that season'}`],
      ],
      effects: [
        ['note', 'Copies are unpublished drafts: review and publish them before scheduling uses them.'],
        ['kept', 'Students, assigned counts, requests and publication status are not copied.'],
        ['note', 'Undoing this means deleting each copied offering one by one.'],
      ],
      confirmLabel: 'Duplicate offerings',
    }, () => duplicateOfferings());
  }

  async function duplicateOfferings(event) {
    event?.preventDefault();
    setDuplicateError('');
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
      setDuplicateError(failure.message);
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
        const instructorRes = await fetch('/api/course-offerings/instructors', { credentials: 'include' });
        if (instructorRes.ok) setInstructorOptions((await instructorRes.json()).instructors ?? []);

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
        setError(withReason('Course offerings could not be loaded', err));
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    fetchData();
  }, []);

  useEffect(() => {
    if (termFilter !== null || loading || !terms.length) return;
    const withOfferings = terms.filter((term) => offerings.some((offering) => (offering.term?._id ?? offering.term) === term._id));
    const now = new Date();
    const upcoming = withOfferings.filter((term) => new Date(term.termEnd) >= now)
      .sort((a, b) => new Date(a.termStart) - new Date(b.termStart))[0];
    const latest = [...withOfferings].sort((a, b) => new Date(b.termStart) - new Date(a.termStart))[0];
    setTermFilter((upcoming ?? latest)?._id ?? 'all');
  }, [termFilter, loading, terms, offerings]);

  function startCreate() {
    setSelectedOfferingId(null);
    setEditingOfferingId(null);
    setNewOffering({
      course: '', term: '', instructors: [], eligibleMajors: [], eligibleSemesters: [],
      lectureSlots: 0, tutorialSlots: 0, labSlots: 0,
      groups: [{ type: 'Lecture', groupNumber: '1', ...newMeeting(), maxCapacity: 30 }],
    });
    setError('');
    setFormError('');
    setPrefillNote('');
    setIsCreating(true);
  }

  function startEdit(offering) {
    setSelectedOfferingId(offering._id);
    setEditingOfferingId(offering._id);
    setNewOffering({
      course: offering.course?._id ?? offering.course,
      term: offering.term?._id ?? offering.term,
      instructors: [...(offering.instructors ?? [])],
      eligibleMajors: [...(offering.eligibleMajors ?? [])],
      eligibleSemesters: [...(offering.eligibleSemesters ?? [])],
      lectureSlots: offering.lectureSlots,
      tutorialSlots: offering.tutorialSlots,
      labSlots: offering.labSlots,
      groups: (offering.groups ?? []).map(({ type, groupNumber, day, startTime, endTime, room, maxCapacity, meetings }) => ({
        type, groupNumber, day, startTime, endTime, room, maxCapacity, meetings,
      })),
    });
    setError('');
    setFormError('');
    setPrefillNote('');
    setIsCreating(true);
  }

  function closeForm() {
    setEditingOfferingId(null);
    setIsCreating(false);
    setFormError('');
  }

  const handleSaveOffering = async (e) => {
    e.preventDefault();
    setFormError('');
    if (!selectedCourse || weeklySlotTotal !== requiredWeeklySlots) {
      setFormError(`Weekly lecture, tutorial and lab slots must total exactly ${requiredWeeklySlots} for the selected course.`);
      return;
    }
    if (!newOffering.instructors.length) {
      setFormError('Choose at least one instructor.');
      return;
    }
    if (!newOffering.eligibleSemesters.length) {
      setFormError('Choose at least one eligible semester.');
      return;
    }
    if (unallocatedGroup) {
      setFormError(`This offering has no weekly ${unallocatedGroup.type.toLowerCase()} sessions, so remove its ${unallocatedGroup.type.toLowerCase()} groups or allocate ${unallocatedGroup.type.toLowerCase()} sessions.`);
      return;
    }
    const incomplete = newOffering.groups.find(group => !sessionsOf(group).every(sessionComplete));
    if (incomplete) {
      const missing = sessionsOf(incomplete).findIndex(session => !sessionComplete(session)) + 1;
      setFormError(`${groupName(incomplete)} needs all ${sessionCount(incomplete)} weekly sessions: session ${missing} is missing a day, time or location.`);
      return;
    }
    if (newOffering.groups.some(group => !String(group.groupNumber).trim())) {
      setFormError('Enter a group number for every group.');
      return;
    }
    const payload = {
      ...newOffering,
      lectureSlots: Number(newOffering.lectureSlots),
      tutorialSlots: Number(newOffering.tutorialSlots),
      labSlots: Number(newOffering.labSlots),
      groups: newOffering.groups.map(group => ({ ...group, meetings: Array.from({ length: Math.max(1, Number(newOffering[`${group.type.toLowerCase()}Slots`])) }, (_, n) => n === 0
        ? { day: group.day, startTime: group.startTime, endTime: group.endTime, room: group.room }
        : group.meetings?.[n] || newMeeting()) })),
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
      setFormError(err.message);
    } finally {
      setIsSaving(false);
    }
  };

  // What deleting an offering takes with it (requirement 26).
  const deletionDetails = (off) => {
    const count = (type) => (off.groups ?? []).filter((group) => group.type === type).length;
    const assigned = (off.groups ?? []).reduce((sum, group) => sum + (group.assignedCount || 0), 0);
    const termName = `${off.term?.season ?? ''} ${off.term?.year ?? ''}`.trim();
    return {
      icon: Trash2, eyebrow: 'Delete offering', irreversible: true,
      title: `Delete the ${off.course?.code} offering in ${termName}?`,
      details: [
        ['Course', `${off.course?.code} – ${off.course?.name}`],
        ['Term', termName],
        ['Groups', `${count('Lecture')} lecture · ${count('Tutorial')} tutorial · ${count('Lab')} lab`],
        ['Students assigned', assigned],
      ],
      effects: [
        ['lost', 'The offering and all of its groups.'],
        ['lost', 'Its place in unpublished standard schedule templates and in scheduling preferences. Recreating the offering won’t bring these back.'],
        ['kept', `${off.course?.code} stays in the course catalogue.`],
        ['note', 'An offering with students assigned can’t be deleted until they are moved or removed.'],
      ],
      confirmLabel: 'Delete offering', cancelLabel: 'Keep offering',
    };
  };

  // Requirement 26: refuse straight away when the list already shows assigned students.
  function requestDelete(off) {
    const assigned = (off.groups ?? []).reduce((sum, group) => sum + (group.assignedCount || 0), 0);
    if (assigned) {
      setNotice('');
      setError(`${off.course?.code} can't be deleted while ${assigned} student${assigned === 1 ? ' is' : 's are'} assigned to its groups. Move or remove those assignments first.`);
      return;
    }
    askConfirm(deletionDetails(off), () => handleDelete(off._id));
  }

  const handleDelete = async (id) => {
    setIsDeleting(true);
    setError('');
    try {
      const res = await fetch(`/api/course-offerings/${id}`, { method: 'DELETE', credentials: 'include' });
      const data = await res.json();
      if (!res.ok) throw new Error(responseErrorMessage(res, data));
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

  const termName = (term) => (term ? `${term.season} ${term.year}` : '');
  const filterTerm = terms.find((term) => term._id === termFilter);
  const inFilterTerm = (offering) => !termFilter || termFilter === 'all' || (offering.term?._id ?? offering.term) === termFilter;
  const termOfferings = offerings.filter(inFilterTerm);
  const needle = search.trim().toLowerCase();
  const visibleOfferings = termOfferings.filter((offering) => {
    if (needle && !`${offering.course?.code} ${offering.course?.name}`.toLowerCase().includes(needle)) return false;
    if (statusFilter === 'published') return offering.isPublished;
    if (statusFilter === 'draft') return !offering.isPublished;
    if (statusFilter === 'clashes') return offering.conflictFlags?.length > 0;
    return true;
  });
  const draftCount = termOfferings.filter((offering) => !offering.isPublished).length;
  const publishedCount = termOfferings.length - draftCount;

  function requestBulkPublish(isPublished) {
    const count = isPublished ? draftCount : publishedCount;
    const flagged = termOfferings.filter((offering) => !offering.isPublished && offering.conflictFlags?.length).length;
    askConfirm({
      tone: isPublished ? 'confirm' : 'caution', icon: isPublished ? CloudUpload : EyeOff,
      eyebrow: isPublished ? 'Publish term' : 'Unpublish term',
      title: `${isPublished ? 'Publish' : 'Unpublish'} ${count} offering${count === 1 ? '' : 's'} in ${termName(filterTerm)}?`,
      details: [['Term', termName(filterTerm)], [isPublished ? 'Unpublished offerings' : 'Published offerings', count]],
      effects: isPublished ? [
        ['note', 'They appear in schedule creation, graduation planning and slot-change requests straight away.'],
        ...(flagged ? [['lost', `${flagged} with timetable clashes stay unpublished until the clashes are reviewed.`]] : []),
      ] : [
        ['lost', 'They stop appearing in schedule creation, graduation planning and slot-change requests.'],
        ['kept', 'Offerings used by a schedule or a published template stay published.'],
        ['note', 'You can publish them again at any time.'],
      ],
      confirmLabel: isPublished ? 'Publish all' : 'Unpublish all',
    }, () => bulkPublish(isPublished));
  }

  async function bulkPublish(isPublished) {
    setIsBulkPublishing(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/course-offerings/publish-term', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ termId: termFilter, isPublished }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'The offerings could not be updated.');
      const changed = new Set(result.changed);
      setOfferings((current) => current.map((offering) => inFilterTerm(offering) && changed.has(offering.course?.code)
        ? { ...offering, isPublished } : offering));
      setNotice(`${isPublished ? 'Published' : 'Unpublished'} ${result.changed.length} offering${result.changed.length === 1 ? '' : 's'} in ${result.term}.${result.skipped.length
        ? ` Skipped ${result.skipped.length}: ${result.skipped.map((item) => `${item.code} (${item.reason})`).join(', ')}.` : ''}`);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setIsBulkPublishing(false);
    }
  }

  const offeringForm = (
    <form className="admin-form offering-form" onSubmit={handleSaveOffering}>
      <div className="admin-form-grid offering-term-course">
      <div className="admin-field">
        <label htmlFor="offering-term">Term</label>
        <Dropdown id="offering-term" value={newOffering.term} onChange={e => setNewOffering({...newOffering, term: e.target.value})} required>
          <option value="">Select Term</option>
          {terms.length === 0 && <option disabled>No terms found in database</option>}
          {terms.map(t => <option key={t._id} value={t._id}>{t.season} {t.year}</option>)}
        </Dropdown>
      </div>
      <div className="admin-field offering-course-field">
        <label htmlFor="offering-course">Course</label>
        <Dropdown id="offering-course" searchable searchPlaceholder="Search by course code or name" value={newOffering.course} onChange={e => selectOfferingCourse(e.target.value)} required>
          <option value="">Select Course</option>
          {courses.length === 0 && <option disabled>No courses found in database</option>}
          {[...courses].sort((a, b) => Boolean(courseUnavailable(a)) - Boolean(courseUnavailable(b))).map(c => {
            const reason = c._id === newOffering.course ? '' : courseUnavailable(c);
            return <option key={c._id} value={c._id} disabled={Boolean(reason)}>
              {c.code} - {c.name} ({c.creditHours} credits){reason ? ` — ${reason}` : ''}
            </option>;
          })}
        </Dropdown>
        {selectedTerm && (
          <small>
            {courses.filter(course => !courseUnavailable(course)).length} of {courses.length} courses can be offered in {selectedTerm.season} {selectedTerm.year}.
            Others aren't offered in {selectedTerm.season} or already have an offering this term.
          </small>
        )}
      </div>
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
          {prefillNote && <p className="offering-slot-help">{prefillNote}</p>}
          <p className={`offering-slot-total${weeklySlotTotal === requiredWeeklySlots ? ' is-complete' : ''}`} aria-live="polite">
            Weekly slots assigned: {weeklySlotTotal} of {requiredWeeklySlots} required.
          </p>
        </fieldset>
      )}
      <div className="admin-form-grid offering-details-grid">
        <div className="admin-field">
          <label htmlFor="offering-instructors">Instructors</label>
          <Dropdown id="offering-instructors" multiple searchable searchPlaceholder="Search by name or email"
            value={newOffering.instructors} onChange={e => setNewOffering(current => ({ ...current, instructors: e.target.value }))}>
            <option value="">None selected</option>
            {instructorOptions.map((person) => (
              <option key={person.email} value={person.email}>{person.fullName} · {person.role} · {person.email}</option>
            ))}
            {/* Older offerings may list someone who is no longer an active TA or advisor; untick them. */}
            {newOffering.instructors.filter((email) => !instructorOptions.some((person) => person.email === email)).map((email) => (
              <option key={email} value={email}>{email} · not an active TA or advisor</option>
            ))}
          </Dropdown>
          <small>Active Teaching Assistants and Advisors. {newOffering.instructors.length} selected.</small>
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
        <fieldset className="admin-field offering-majors offering-semesters">
          <legend>Eligible semesters</legend>
          {[['regular', onCycleSemesters], ['off-cycle', offCycleSemesters]].filter(([, list]) => list.length).map(([kind, list]) => (
            <div className={`offering-semester-row is-${kind}`} key={kind}>
              {offCycleSemesters.length > 0 && (
                <span className="offering-semester-kind">
                  {kind === 'regular' ? `${selectedTerm.season} semesters` : 'Off-cycle (irregular students only)'}
                </span>
              )}
              <div className="offering-major-options">
                {list.map((semester) => (
                  <label key={semester}>
                    <input type="checkbox" checked={newOffering.eligibleSemesters.includes(semester)}
                      onChange={e => toggleSemester(semester, e.target.checked)} />
                    {semester}
                  </label>
                ))}
              </div>
            </div>
          ))}
          {offCycleChosen.length > 0 && (
            <small>
              Semester{offCycleChosen.length === 1 ? '' : 's'} {offCycleChosen.join(', ')} {offCycleChosen.length === 1 ? 'isn’t a regular' : 'aren’t regular'} {selectedTerm.season} semester{offCycleChosen.length === 1 ? '' : 's'}: only off-cycle advising students there can take it.
            </small>
          )}
        </fieldset>
      </div>
      <section className="offering-groups" aria-labelledby="offering-groups-heading">
        <div className="offering-groups-heading">
          <div>
            <h4 id="offering-groups-heading">Lecture, tutorial and lab groups</h4>
            <p>Set a meeting time, location and capacity for each group. Assigned students start at 0.</p>
          </div>
          <div className="offering-group-add-actions">
            <Button type="button" onClick={addGroup} disabled={!allocatedTypes.length}
              title={allocatedTypes.length ? undefined : 'Allocate weekly lecture, tutorial or lab sessions first'}>Add group</Button>
          </div>
        </div>
        <div className="offering-group-list">
          {newOffering.groups.map((group, index) => (
            <fieldset className="offering-group-card" key={`${group.type}-${index}`}>
              <legend>{groupName(group)} · {sessionCount(group)} session{sessionCount(group) === 1 ? '' : 's'} a week</legend>
              <div className="offering-group-fields">
                <div className="admin-field">
                  <label htmlFor={`offering-group-type-${index}`}>Type</label>
                  <Dropdown id={`offering-group-type-${index}`} value={group.type} onChange={e => updateGroup(index, 'type', e.target.value)}>
                    {GROUP_TYPES.map(type => (
                      <option key={type} value={type} disabled={Boolean(selectedCourse) && !allocatedTypes.includes(type)}>
                        {type}{!selectedCourse || allocatedTypes.includes(type) ? '' : ' (none allocated per week)'}
                      </option>
                    ))}
                  </Dropdown>
                  {/* Only once a course is chosen: before that, nothing is allocated yet. */}
                  {selectedCourse && !allocatedTypes.includes(group.type) && (
                    <p className="field-error">No weekly {group.type.toLowerCase()} sessions are allocated. Change the type or remove this group.</p>
                  )}
                </div>
                <div className="admin-field">
                  <label htmlFor={`offering-group-number-${index}`}>Group number</label>
                  <input id={`offering-group-number-${index}`} value={group.groupNumber} onChange={e => updateGroup(index, 'groupNumber', e.target.value)} required maxLength="30" />
                </div>
                <div className="admin-field">
                  <label htmlFor={`offering-group-capacity-${index}`}>Maximum capacity</label>
                  <input id={`offering-group-capacity-${index}`} type="number" min="1" value={group.maxCapacity} onChange={e => updateGroup(index, 'maxCapacity', e.target.value)} required />
                </div>
              </div>
              {groupSessions(group, index)}
              <div className="offering-group-card-actions">
                <Button type="button" compact onClick={() => duplicateGroup(index)}
                  aria-label={`Duplicate ${groupName(group)}`}>
                  <Copy size={14} aria-hidden="true" /> Duplicate group
                </Button>
                <IconButton kind="delete" label={`Remove ${groupName(group)}`} onClick={() => removeGroup(index)} />
              </div>
            </fieldset>
          ))}
        </div>
      </section>
      {formError && <p className="form-error" role="alert" ref={formErrorRef}>{formError}</p>}
      <div className="admin-form-actions">
        <Button type="submit" variant="primary" disabled={isSaving}>
          {isSaving ? 'Saving…' : editingOfferingId ? 'Save changes' : 'Create offering'}
        </Button>
        {/* Leaves the form without saving; an edited offering stays open showing its saved details. */}
        <Button type="button" variant="quiet" disabled={isSaving} onClick={closeForm}>
          {editingOfferingId ? 'Cancel editing' : 'Cancel'}
        </Button>
      </div>
    </form>
  );

  if (loading) return <LoadingState label="Loading offerings" />;

  // Creating and editing get their own view instead of opening inside the list.
  if (isCreating) {
    const editing = offerings.find((offering) => offering._id === editingOfferingId);
    return (
      <div className="course-offerings-page">
        {confirmDialog}
        <div className="admin-panel-heading">
          <h2>{editing ? `Edit ${editing.course?.code} – ${termName(editing.term)}` : 'New course offering'}</h2>
          <Button type="button" variant="quiet" disabled={isSaving} onClick={closeForm}>Back to course offerings</Button>
        </div>
        {offeringForm}
      </div>
    );
  }

  return (
    <div className="course-offerings-page">
      {confirmDialog}
      <div className="admin-panel-heading">
        <h2>Course offerings</h2>
        <div className="admin-heading-actions">
          {/* Duplicating is occasional, so its form stays closed until asked for. */}
          <Button type="button" aria-expanded={showDuplicate} aria-controls="offering-duplication-panel"
            onClick={() => setShowDuplicate(!showDuplicate)}>
            {showDuplicate ? 'Close duplication' : 'Duplicate from a previous term'}
          </Button>
          <Button type="button" variant="primary" onClick={startCreate}>Create New Offering</Button>
        </div>
      </div>

      {error && <p className="form-error" role="alert" ref={errorRef}>{error}</p>}

      {showDuplicate && (
        <form className="offering-duplication-panel" id="offering-duplication-panel" onSubmit={requestDuplicate}>
          <div>
            <h3>Duplicate course offerings</h3>
            <p>Copy an earlier term into an existing target term as unpublished drafts. Courses already offered in the target term, or not offered in its season, are skipped.</p>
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
            <Button type="submit" disabled={isDuplicating}>
              {isDuplicating ? 'Duplicating…' : 'Duplicate offerings'}
            </Button>
          </div>
          {duplicateError && <p className="form-error" role="alert" ref={duplicateErrorRef}>{duplicateError}</p>}
          {duplicationSummary && <div className="offering-duplication-summary" role="status">
            <strong>Copied {duplicationSummary.created.length} offering(s); skipped {duplicationSummary.skipped.length}.</strong>
            {duplicationSummary.skipped.length > 0 && <p>Skipped: {duplicationSummary.skipped.join(', ')}</p>}
            {duplicationSummary.skippedOutOfSeason?.length > 0 && <p>Not offered in {duplicationSummary.targetTerm.season}: {duplicationSummary.skippedOutOfSeason.join(', ')}</p>}
            {duplicationSummary.created.some((offering) => offering.conflictFlags?.length > 0) && <p>Review room or instructor conflicts on the copied drafts before publishing.</p>}
          </div>}
        </form>
      )}

      <div className="offering-list-toolbar">
        <div className="offering-list-filters">
          <label className="admin-field">Term
            <Dropdown value={termFilter ?? 'all'} onChange={(event) => setTermFilter(event.target.value)}>
              <option value="all">All terms</option>
              {terms.map((term) => {
                const count = offerings.filter((offering) => (offering.term?._id ?? offering.term) === term._id).length;
                return <option key={term._id} value={term._id}>{termName(term)} ({count})</option>;
              })}
            </Dropdown>
          </label>
          <label className="admin-field">Course
            <input type="search" value={search} placeholder="Code or name" onChange={(event) => setSearch(event.target.value)} />
          </label>
          <label className="admin-field">Status
            <Dropdown value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="all">All</option>
              <option value="published">Published</option>
              <option value="draft">Unpublished</option>
              <option value="clashes">Has clashes</option>
            </Dropdown>
          </label>
        </div>
        {filterTerm && (
          <div className="offering-bulk-actions">
            <Button type="button" compact disabled={isBulkPublishing || !draftCount} onClick={() => requestBulkPublish(true)}>
              Publish all drafts ({draftCount})
            </Button>
            <Button type="button" compact disabled={isBulkPublishing || !publishedCount} onClick={() => requestBulkPublish(false)}>
              Unpublish all ({publishedCount})
            </Button>
          </div>
        )}
      </div>
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      <p className="offering-list-count">
        Showing {visibleOfferings.length} of {termOfferings.length} offering{termOfferings.length === 1 ? '' : 's'}{filterTerm ? ` in ${termName(filterTerm)}` : ''}.
      </p>

      <div className="admin-table-wrap">
      <table className="admin-table">
        <thead>
          <tr>
            <th>Course</th>
            <th>Term</th>
            <th>Publication</th>
            <th>Weekly sessions</th>
            <th scope="col" className="row-actions"><span className="visually-hidden">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {visibleOfferings.map(off => (
            <Fragment key={off._id}>
            <tr className={selectedOfferingId === off._id || editingOfferingId === off._id ? 'offering-row-expanded' : ''}>
              <td>
                <Button type="button" variant="quiet" className="offering-course-link"
                  onClick={() => {
                    setEditingOfferingId(null);
                    setIsCreating(false);
                    setSelectedOfferingId(selectedOfferingId === off._id ? null : off._id);
                  }}
                  aria-label={`View details for ${off.course?.code} in ${off.term?.season} ${off.term?.year}`}>
                  {off.course?.code} - {off.course?.name}
                </Button>
              </td>
              <td>{off.term?.season} {off.term?.year}</td>
              <td>
                <span className={`status-badge ${off.isPublished ? 'is-published' : 'is-draft'}`}>
                  {off.isPublished ? 'Published' : 'Unpublished'}
                </span>
                {off.conflictFlags?.length > 0 && (
                  <span className="status-badge is-warning" title="Timetable clashes to review">
                    {off.conflictFlags.length} clash{off.conflictFlags.length === 1 ? '' : 'es'}
                  </span>
                )}
              </td>
              <td>
                <div>{off.lectureSlots} lecture · {off.tutorialSlots} tutorial · {off.labSlots} lab</div>
                <small>{off.groups?.length || 0} groups</small>
              </td>
              <td className="row-actions">
                <div className="table-actions">
                <Button type="button" compact onClick={() => togglePublication(off)}
                  disabled={publishingOfferingId === off._id}>
                  {/* The hidden "Unpublish" sets the width, so the row doesn't shift when the label changes. */}
                  <span className="publish-toggle-label">
                    <span className="publish-toggle-sizer" aria-hidden="true">Unpublish</span>
                    <span>{publishingOfferingId === off._id ? 'Updating…' : off.isPublished ? 'Unpublish' : 'Publish'}</span>
                  </span>
                </Button>
                <IconButton kind="edit" label={`Edit ${off.course?.code} offering`} onClick={() => {
                  setSelectedOfferingId(null);
                  startEdit(off);
                }} />
                <IconButton kind="delete" label={`Delete ${off.course?.code} offering`}
                  onClick={() => requestDelete(off)} disabled={isDeleting || publishingOfferingId === off._id} />
                </div>
              </td>
            </tr>
            {selectedOfferingId === off._id && (
              <tr className="offering-expanded-row">
                <td colSpan="5">
                  <section className="offering-detail-panel" aria-labelledby={`offering-detail-heading-${off._id}`}>
                    <div className="offering-detail-heading">
                      <h3 id={`offering-detail-heading-${off._id}`}>
                        {off.course?.code} — {off.course?.name}
                      </h3>
                      <Button type="button" variant="quiet" onClick={() => setSelectedOfferingId(null)}>
                        Close details
                      </Button>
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
                    {off.conflictFlags?.length > 0 && (
                      <div className="offering-clash-list" role="note">
                        <h4>Timetable clashes to review</h4>
                        <ul>{off.conflictFlags.map((flag, index) => <li key={index}>{flag.message}</li>)}</ul>
                        <p>Edit the groups to move them, or publish anyway if the clash is intended.</p>
                      </div>
                    )}
                    <h4>Groups</h4>
                    {off.groups?.length ? (
                      <div className="admin-table-wrap">
                        <table className="admin-table">
                          <thead><tr><th>Type</th><th>Group</th><th>Day</th><th>Time</th><th>Location</th><th>Max capacity</th><th>Assigned</th><th>Remaining</th></tr></thead>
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
          {visibleOfferings.length === 0 && (
            <tr><td colSpan="5">{offerings.length ? 'No offerings match these filters.' : 'No course offerings found.'}</td></tr>
          )}
        </tbody>
      </table>
      </div>
    </div>
  );
}
