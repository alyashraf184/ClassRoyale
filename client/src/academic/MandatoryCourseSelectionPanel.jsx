import { useEffect, useState } from 'react';
import LoadingState from '../components/LoadingState.jsx';

function sameIds(left, right) {
  const sortedLeft = [...left].sort();
  const sortedRight = [...right].sort();
  return sortedLeft.length === sortedRight.length && sortedLeft.every((id, index) => id === sortedRight[index]);
}

export default function MandatoryCourseSelectionPanel({ studentId, draftId, revision, onSessionExpired, onSaved }) {
  const [data, setData] = useState(null);
  const [selectedCourseIds, setSelectedCourseIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      setLoading(true);
      setError('');
      setData(null);

      try {
        const response = await fetch(
          `/api/student-schedule/students/${encodeURIComponent(studentId)}/mandatory-courses`,
          {
            credentials: 'include',
            signal: controller.signal,
          }
        );

        if (response.status === 401) {
          onSessionExpired();
          return;
        }

        const result = await response.json();

        if (!response.ok) {
          throw new Error(result.error || 'Unable to load mandatory courses.');
        }

        if (!controller.signal.aborted) {
          setData(result);
          setSelectedCourseIds(result.selectedCourseIds);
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
  }, [studentId, draftId, revision, refresh]);

  const selectedIds = new Set(selectedCourseIds);

  const selectedCreditHours = data?.candidates
    .filter((course) => course.courseId && selectedIds.has(course.courseId))
    .reduce((sum, course) => sum + course.creditHours, 0) ?? 0;

  const otherDraftCreditHours = data?.otherDraftCreditHours ?? 0;

  const totalCreditHours = selectedCreditHours + otherDraftCreditHours;

  const allowedHours = data?.creditHourAllowance?.allowedHours ?? null;
  const extraCreditHours = (data?.otherExtraHours ?? 0) + (data?.candidates ?? [])
    .filter((course) => selectedIds.has(course.courseId))
    .reduce((sum, course) => sum + course.approvedExtraHours, 0);

  const remainingCreditHours = allowedHours == null
    ? null
    : Math.max(0, allowedHours + extraCreditHours - totalCreditHours);

  const overAllowance = allowedHours != null && totalCreditHours > allowedHours + extraCreditHours;

  const unavailableSelection = data?.candidates.some((course) => (
    course.courseId && selectedIds.has(course.courseId) && !course.available && !data.selectedCourseIds.includes(course.courseId)
  ));

  const hasChanges = data && (
    data.draft.selectionNeedsRepair || !sameIds(selectedCourseIds, data.selectedCourseIds)
    || (data.candidates.length > 0 && !data.draft.mandatoryCourseSelectionCompleted)
  );

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError('');

    try {
      const response = await fetch(
        `/api/student-schedule/students/${encodeURIComponent(studentId)}/mandatory-courses`,
        {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: data.draft.revision,
            courseIds: selectedCourseIds,
          }),
        }
      );

      if (response.status === 401) {
        onSessionExpired();
        return;
      }

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'Unable to save mandatory courses.');
      }

      await onSaved();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      className="course-detail-card no-print"
      aria-labelledby="mandatory-course-selection-heading"
    >
      <h2 id="mandatory-course-selection-heading">
        Select mandatory courses
      </h2>

      <p>
        Choose the mandatory candidates for this term first.
        Their credit hours use the student's allowance before any other courses can be added.
      </p>

      {loading ? (
        <LoadingState label="Loading mandatory course selection" />
      ) : error && !data ? (
        <div role="alert">
          <p>{error}</p>
          <button
            className="text-button"
            type="button"
            onClick={() => setRefresh((value) => value + 1)}
          >
            Try again
          </button>
        </div>
      ) : data && (
        <>
          <div className="schedule-summary" role="status">
            <div>
              <span>Selected credit hours</span>
              <strong>{totalCreditHours}</strong>
            </div>

            <div>
              <span>Allowed credit hours</span>
              <strong>{allowedHours ?? 'Not available'}</strong>
            </div>

            <div>
              <span>Extra credit hours</span>
              <strong>{extraCreditHours ?? 'Not available'}</strong>
            </div>

            <div>
              <span>Remaining credit hours</span>
              <strong>{remainingCreditHours ?? 'Not available'}</strong>
            </div>
          </div>

          <p>
            Selected mandatory courses: {selectedCreditHours} credit hours
            {otherDraftCreditHours > 0 && (
              <>
                {' · '}Other draft courses: {otherDraftCreditHours} credit hours
              </>
            )}
          </p>

          {overAllowance && (
            <p
              className="schedule-assignment-error"
              role="alert"
            >
              Selected courses exceed the credit-hour allowance.
            </p>
          )}

          {data.candidates.length ? (
            <form onSubmit={save}>
              <div className="schedule-table-wrap">
                <table className="schedule-table">
                  <thead>
                    <tr>
                      <th scope="col">Include</th>
                      <th scope="col">Course</th>
                      <th scope="col">Credit hours</th>
                      <th scope="col">Reason</th>
                      <th scope="col">Prerequisites</th>
                      <th scope="col">Term eligibility</th>
                    </tr>
                  </thead>

                  <tbody>
                    {data.candidates.map((course) => (
                      <tr key={course.courseId || course.courseCode}>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`Include ${course.courseCode}`}
                            checked={Boolean(
                              course.courseId && selectedIds.has(course.courseId)
                            )}
                            disabled={
                              !course.courseId
                              || (!course.available && !selectedIds.has(course.courseId))
                              || saving
                            }
                            onChange={(event) =>
                              setSelectedCourseIds((current) =>
                                event.target.checked
                                  ? [...current, course.courseId]
                                  : current.filter((id) => id !== course.courseId)
                              )
                            }
                          />
                        </td>

                        <th scope="row">
                          {course.courseCode}
                          <span className="course-picker">
                            {course.courseName}
                          </span>
                        </th>

                        <td>{course.creditHours}</td>
                        <td>{course.reasons.join(', ')}</td>

                        <td>
                          {course.prerequisites.length
                            ? course.prerequisites
                                .map((item) =>
                                  `${item.code} (${item.passed ? 'met' : 'not met'})`
                                )
                                .join(', ')
                            : 'None'}
                        </td>

                        <td>
                          {course.available
                            ? 'Available'
                            : course.availabilityReason}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {error && (
                <p
                  className="schedule-assignment-error"
                  role="alert"
                >
                  {error}
                </p>
              )}

              <button
                className="schedule-action-button"
                type="submit"
                disabled={
                  saving
                  || !hasChanges
                  || overAllowance
                  || unavailableSelection
                  || (allowedHours == null && selectedCourseIds.length > 0)
                }
              >
                {saving
                  ? 'Saving mandatory courses…'
                  : 'Save mandatory course selection'}
              </button>
            </form>
          ) : (
            <div>
              <p>No mandatory-course candidates are available for this student.</p>

              {!data.draft.mandatoryCourseSelectionCompleted && (
                <button
                  className="schedule-action-button"
                  type="button"
                  onClick={save}
                  disabled={saving}
                >
                  {saving
                    ? 'Saving mandatory courses…'
                    : 'Complete mandatory course selection'}
                </button>
              )}

              {error && (
                <p className="schedule-assignment-error" role="alert">
                  {error}
                </p>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}