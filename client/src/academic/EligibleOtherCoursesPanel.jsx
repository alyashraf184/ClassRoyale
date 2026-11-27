import ConfirmDialog from '../components/ConfirmDialog.jsx';
import Button from '../components/Button.jsx';
import IconButton from '../components/IconButton.jsx';

import { useEffect, useRef, useState } from 'react';
import '../advising/advising.css';
import './academic.css';
import Dropdown from '../components/Dropdown.jsx';
import DraftCreditSummary from './DraftCreditSummary.jsx';
import LoadingState from '../components/LoadingState.jsx';
import { semesterLabel } from '../utils/semester.js';

export default function EligibleOtherCoursesPanel({
  studentId,
  onBack,
  onSessionExpired,
  backLabel = 'Back',
}) {
  const [terms, setTerms] = useState([]);
  const [selection, setSelection] = useState({ studentId, termId: '' });
  const selectedTermId = selection.studentId === studentId ? selection.termId : '';

  const [termList, setTermList] = useState(null);
  const [detail, setDetail] = useState(null);
  const [draft, setDraft] = useState(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [removalTarget, setRemovalTarget] = useState(null);
  const [busyCourse, setBusyCourse] = useState('');
  const [refresh, setRefresh] = useState(0);

  const heading = useRef(null);

  useEffect(() => {
    if (onBack) heading.current?.focus();
  }, [studentId]);

  useEffect(() => {
    const controller = new AbortController();
    const base = `/api/eligible-other-courses/students/${encodeURIComponent(studentId)}/terms`;

    async function load() {
      setLoading(true);
      setError('');
      setActionError('');
      setDetail(null);
      setDraft(null);
      setTerms([]);
      setTermList(null);

      try {
        const listResponse = await fetch(base, {
          credentials: 'include',
          signal: controller.signal,
        });

        if (listResponse.status === 401) {
          onSessionExpired();
          return;
        }

        const list = await listResponse.json();

        if (!listResponse.ok) {
          throw new Error(list.error || 'Unable to load eligible courses.');
        }

        const termId = list.terms.some(
          (term) => String(term.id) === String(selectedTermId)
        )
          ? selectedTermId
          : list.terms[0]?.id;

        let loaded = null;

        if (termId) {
          const response = await fetch(
            `${base}/${encodeURIComponent(termId)}`,
            {
              credentials: 'include',
              signal: controller.signal,
            }
          );

          if (response.status === 401) {
            onSessionExpired();
            return;
          }

          loaded = await response.json();

          if (!response.ok) {
            throw new Error(
              loaded.error || 'Unable to load eligible courses.'
            );
          }
        }

        const draftResponse = await fetch(
          `/api/student-schedule/students/${encodeURIComponent(studentId)}/current`,
          {
            credentials: 'include',
            signal: controller.signal,
          }
        );

        if (draftResponse.status === 401) {
          onSessionExpired();
          return;
        }

        const draftResult = await draftResponse.json();

        if (!draftResponse.ok && draftResponse.status !== 404) {
          throw new Error(
            draftResult.error || 'Unable to load the draft schedule.'
          );
        }

        if (!controller.signal.aborted) {
          setTermList(list);
          setTerms(list.terms);
          setDetail(loaded);
          setDraft(draftResponse.ok ? draftResult : null);
        }
      } catch (failure) {
        if (!controller.signal.aborted) {
          setError(failure.message);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    load();

    return () => controller.abort();
  }, [studentId, selectedTermId, refresh]);

  const student = detail?.student || termList?.student;

  const draftTermId = draft?.schedule?.term?.id
    || draft?.schedule?.term?._id
    || draft?.schedule?.term;

  const sameTerm = Boolean(
    detail?.term?.id
    && draftTermId
    && String(detail.term.id) === String(draftTermId)
  );

  const hasOpenDraft = Boolean(
    draft?.review?.draftId
    && draft.review.canEdit
    && sameTerm
  );

  const addedCourses = new Set(
    (draft?.schedule?.courses || []).map(
      (course) => String(course.courseCode).toUpperCase()
    )
  );

  const baseUrl = detail?.term?.id
    ? `/api/eligible-other-courses/students/${encodeURIComponent(studentId)}/terms/${encodeURIComponent(detail.term.id)}/courses`
    : '';

  async function refreshDraft() {
    const response = await fetch(
      `/api/student-schedule/students/${encodeURIComponent(studentId)}/current`,
      { credentials: 'include' }
    );

    if (response.status === 401) {
      onSessionExpired();
      return;
    }

    const result = await response.json();

    if (!response.ok) {
      throw new Error(
        'The schedule could not be refreshed. Click Refresh.'
      );
    }

    setDraft(result);
  }

  async function addCourse(courseCode) {
    if (!hasOpenDraft || !draft.review.mandatoryCourseSelectionCompleted || busyCourse) return;

    setBusyCourse(courseCode);
    setActionError('');
    setActionMessage('');

    try {
      const response = await fetch(baseUrl, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          courseCode,
          revision: draft.review.revision,
        }),
      });

      if (response.status === 401) {
        onSessionExpired();
        return;
      }

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error || 'Unable to add this course to the draft.'
        );
      }

      setActionMessage(result.message || 'Course added successfully.');
      await refreshDraft();
    } catch (failure) {
      setActionError(failure.message);
    } finally {
      setBusyCourse('');
    }
  }

  // Requirement 72: Remove a non-mandatory course from the draft.
  async function removeCourse(courseCode) {
    if (!draft?.review?.canEdit || !draftTermId || busyCourse) return;

    setBusyCourse(courseCode);
    setActionError('');
    setActionMessage('');

    try {
      const response = await fetch(
        `/api/eligible-other-courses/students/${encodeURIComponent(studentId)}/terms/${encodeURIComponent(draftTermId)}/courses/${encodeURIComponent(courseCode)}`,
        {
          method: 'DELETE',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            revision: draft.review.revision,
          }),
        }
      );

      if (response.status === 401) {
        onSessionExpired();
        return;
      }

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error || 'Unable to remove this course.'
        );
      }

      setActionMessage(result.message || 'Course removed successfully.');
      await refreshDraft();
    } catch (failure) {
      setActionError(failure.message);
    } finally {
      setBusyCourse('');
    }
  }

  return (
    <section
      className="advising-students-page academic-history-page"
      aria-labelledby="eligible-other-courses-title"
    >
      {removalTarget && <ConfirmDialog tone="caution" subdued eyebrow="Remove from draft"
        title={`Remove ${removalTarget} from this draft?`}
        details={[['Course', removalTarget], ['Draft', draft.schedule.term.name]]}
        effects={[
          ['lost', 'The course and its assigned lecture, tutorial and lab groups leave the draft schedule.'],
          ['kept', 'You can add it back while the draft is still open.'],
        ]}
        confirmLabel="Remove course" cancelLabel="Keep course" onDismiss={() => setRemovalTarget(null)}
        onConfirm={() => { setRemovalTarget(null); void removeCourse(removalTarget); }} />}
      <div className="advising-directory-heading">
        <div>
          <h1
            id="eligible-other-courses-title"
            tabIndex={-1}
            ref={heading}
          >
            {student?.fullName || 'Eligible courses'}
          </h1>

          {student && (
            <p className="advising-directory-intro">
              {[
                student.studentId || 'Student ID not provided',
                student.major || 'Major not provided',
                student.currentSemester
                  ? semesterLabel(student.currentSemester)
                  : 'Semester not recorded',
              ].join(' · ')}
            </p>
          )}
        </div>

        <div className="advising-directory-actions">
          <Button
            variant="quiet"
            type="button"
            disabled={loading || Boolean(busyCourse)}
            onClick={() => {
              setActionMessage('');
              setRefresh((value) => value + 1);
            }}
          >
            Refresh
          </Button>

          {onBack && (
            <Button
              variant="quiet"
              type="button"
              onClick={onBack}
            >
              {backLabel}
            </Button>
          )}
        </div>
      </div>

      <p className="mandatory-rule">
        Only published offerings for the student's major, current
        semester and term season are considered. Passed courses and
        courses with unmet prerequisites are excluded.
      </p>

      {draft?.review?.creditHours && <section aria-label="Draft credit totals">
        <h2>Credit hours for {draft.schedule.term.name}</h2>
        <DraftCreditSummary {...draft.review.creditHours} />
      </section>}
      {actionMessage && <p role="status">{actionMessage}</p>}
      {actionError && <p className="schedule-assignment-error" role="alert">{actionError}</p>}
      {draft?.review?.canEdit && draft.review.removableCourseCodes?.length > 0 && (
        <section className="advising-detail-section" aria-label="Selected non-mandatory courses">
          <h2>Non-mandatory courses in {draft.schedule.term.name}</h2>
          <ul>{draft.schedule.courses.filter((course) => draft.review.removableCourseCodes.includes(course.courseCode)).map((course) => (
            <li key={course.courseCode}>
              {course.courseCode} · {course.courseName}{' '}
              <IconButton kind="delete" disabled={Boolean(busyCourse)} busy={busyCourse === course.courseCode}
                label={'Remove ' + course.courseCode + ' from draft'} onClick={() => setRemovalTarget(course.courseCode)} />
            </li>
          ))}</ul>
        </section>
      )}
      {hasOpenDraft && !draft.review.mandatoryCourseSelectionCompleted && <p role="status">Complete mandatory course selection before adding other courses.</p>}
      {!loading && termList?.availabilityMessage && (
        <p role="status">{termList.availabilityMessage}</p>
      )}

      {!loading && terms.length > 0 && (
        <div className="advising-search-field preferences-term-picker">
          <label htmlFor="eligible-other-courses-term">Term</label>

          <Dropdown
            id="eligible-other-courses-term"
            value={detail?.term.id || selectedTermId}
            disabled={loading || Boolean(busyCourse)}
            onChange={(event) => {
              setActionMessage('');
              setSelection({
                studentId,
                termId: event.target.value,
              });
            }}
          >
            {terms.map((term) => (
              <option key={term.id} value={term.id}>
                {term.name}
              </option>
            ))}
          </Dropdown>
        </div>
      )}

      {loading ? (
        <LoadingState label="Loading eligible courses" />
      ) : error ? (
        <div role="alert" className="advising-directory-error">
          <p>{error}</p>

          <Button
            type="button"
            onClick={() => setRefresh((value) => value + 1)}
          >
            Try again
          </Button>
        </div>
      ) : !terms.length ? (
        <p>
          No published course offerings are available for this
          student's major and semester.
        </p>
      ) : detail && (
        <section
          className="advising-detail-section"
          aria-labelledby="eligible-other-courses-term-heading"
        >
          <h2 id="eligible-other-courses-term-heading">
            {detail.term.name}
          </h2>

          {!hasOpenDraft && (
            <p role="status">
              No editable open draft exists for this term.
              Create an open draft for this term before adding or removing courses.
            </p>
          )}

          {detail.courses.length ? (
            <div
              className="advising-directory-table-wrap"
              role="region"
              aria-label="Other eligible courses"
              tabIndex={0}
            >
              <table className="advising-directory-table">
                <caption className="advising-directory-caption">
                  Other courses the student may take in {detail.term.name}
                </caption>

                <thead>
                  <tr>
                    <th scope="col">Course code</th>
                    <th scope="col">Course name</th>
                    <th scope="col">Credit hours</th>
                    <th scope="col">Recommended semester</th>
                    <th scope="col">Prerequisites</th>
                    <th scope="col" className="row-actions"><span className="visually-hidden">Actions</span></th>
                  </tr>
                </thead>

                <tbody>
                  {detail.courses.map((course) => {
                    const alreadyAdded = sameTerm && addedCourses.has(
                      course.code.toUpperCase()
                    );

                    return (
                      <tr key={course.code}>
                        <th scope="row">{course.code}</th>
                        <td>{course.name}</td>
                        <td>{course.creditHours}</td>
                        <td>
                          {course.recommendedSemester ?? 'Not recorded'}
                        </td>

                        <td>
                          {course.prerequisites.length
                            ? course.prerequisites.map((prerequisite) => (
                                <span
                                  key={prerequisite.code}
                                  className="academic-prerequisite is-passed"
                                >
                                  {prerequisite.code} (met)
                                </span>
                              ))
                            : 'None'}
                        </td>

                        <td className="row-actions">
                          {alreadyAdded ? (
                            <span>In draft</span>
                          ) : (
                            <Button
                              variant="primary"
                              type="button"
                              disabled={!hasOpenDraft || !draft.review.mandatoryCourseSelectionCompleted || Boolean(busyCourse)}
                              onClick={() => addCourse(course.code)}
                            >
                              {busyCourse === course.code
                                ? 'Adding...'
                                : 'Add to Draft Schedule'}
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p>No other courses are eligible to take in this term.</p>
          )}
        </section>
      )}
    </section>
  );
}
