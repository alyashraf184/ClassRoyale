import Button from '../components/Button.jsx';
import { useConfirm } from '../components/ConfirmDialog.jsx';
import { ListChecks } from 'lucide-react';
import { useEffect, useState } from 'react';
import DraftCreditSummary from './DraftCreditSummary.jsx';
import LoadingState from '../components/LoadingState.jsx';

function sameIds(left, right) {
  const sortedLeft = [...left].sort();
  const sortedRight = [...right].sort();
  return sortedLeft.length === sortedRight.length && sortedLeft.every((id, index) => id === sortedRight[index]);
}

// `embedded`: shown inside the draft builder's step 1, which supplies the heading.
export default function MandatoryCourseSelectionPanel({ studentId, draftId, revision, showCreditSummary, embedded = false, onSessionExpired, onSaved }) {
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

  const [confirmDialog, askConfirm] = useConfirm();

  async function save(event) {
    event?.preventDefault();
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
      className={embedded ? 'mandatory-course-selection no-print' : 'course-detail-card no-print'}
      aria-labelledby={embedded ? undefined : 'mandatory-course-selection-heading'}
      aria-label={embedded ? 'Mandatory course selection' : undefined}
    >
      {!embedded && <>
        <h2 id="mandatory-course-selection-heading">
          Select mandatory courses
        </h2>

        <p>
          Choose the mandatory candidates for this term first.
          Their credit hours use the student's allowance before any other courses can be added.
        </p>
      </>}

      {loading ? (
        <LoadingState label="Loading mandatory course selection" />
      ) : error && !data ? (
        <div role="alert">
          <p>{error}</p>
          <Button
            type="button"
            onClick={() => setRefresh((value) => value + 1)}
          >
            Try again
          </Button>
        </div>
      ) : data && (
        <>
          {showCreditSummary && (
            <DraftCreditSummary selected={totalCreditHours} allowed={allowedHours} extra={extraCreditHours} remaining={remainingCreditHours} />
          )}

          {/* The draft review already shows the credit-hour summary; this line follows the ticked boxes. */}
          {allowedHours != null && (
            <p className="mandatory-selection-total">
              Selected mandatory courses: {selectedCreditHours} credit hours
              {otherDraftCreditHours > 0 && (
                <>
                  {' · '}Other draft courses: {otherDraftCreditHours} credit hours
                </>
              )}
            </p>
          )}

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
                          <span className="mandatory-course-name">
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

              <Button
                variant="primary"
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
              </Button>
              {!sameIds(selectedCourseIds, data.selectedCourseIds) && (
                <Button variant="quiet" type="button" disabled={saving}
                  onClick={() => setSelectedCourseIds(data.selectedCourseIds)}>
                  Discard changes
                </Button>
              )}
            </form>
          ) : (
            <div>
              <p>No mandatory-course candidates are available for this student.</p>

              {confirmDialog}
              {!data.draft.mandatoryCourseSelectionCompleted && (
                <Button
                  variant="primary"
                  type="button"
                  onClick={() => askConfirm({
                    tone: 'confirm', subdued: true, icon: ListChecks, eyebrow: 'Mandatory courses',
                    title: 'Complete the mandatory course selection?',
                    effects: [
                      ['note', 'No mandatory-course candidates are available, so the draft continues with none selected.'],
                      ['note', 'The draft moves on to the next advising step.'],
                    ],
                    confirmLabel: 'Complete selection',
                  }, () => save())}
                  disabled={saving}
                >
                  {saving
                    ? 'Saving mandatory courses…'
                    : 'Complete mandatory course selection'}
                </Button>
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
