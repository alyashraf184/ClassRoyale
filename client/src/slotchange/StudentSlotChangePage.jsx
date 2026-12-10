import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, ChevronLeft, ChevronRight, CircleCheck, Info, Undo2 } from 'lucide-react';
import Button from '../components/Button.jsx';
import LoadingState from '../components/LoadingState.jsx';
import { useConfirm } from '../components/ConfirmDialog.jsx';
import { withReason } from '../utils/apiErrors.js';
import ScheduleGrid, { meetingsFor } from '../swaps/ScheduleGrid.jsx';
import ScheduleComparison from '../comparison/ScheduleComparison.jsx';
import {
  call, COMPONENTS, COMPONENT_LABEL, ComponentTag, GroupOption, SlotCard, SlotMove, usableFirst, StatusPill, formatDate, formatDateTime, meetingText, slotText,
} from './slotChangeUi.jsx';

// Requirements 40-42: an Advising Student asks to change one lecture, tutorial or lab slot of
// their Ready for Student Review schedule, follows the answer, and can withdraw while pending.
const HISTORY_PAGE_SIZE = 3;

export default function StudentSlotChangePage({ onBack, onSessionExpired }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState(null); // { course, type }
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [historyPage, setHistoryPage] = useState(0);
  const [confirmDialog, askConfirm] = useConfirm();

  const load = useCallback(async () => {
    try { setData(await call('/api/slot-change-requests/mine', onSessionExpired)); }
    catch (failure) { setError(withReason('Your slot-change requests could not be loaded', failure)); }
  }, [onSessionExpired]);
  useEffect(() => { void load(); }, [load]);

  const pendingFor = (course, type) => data?.pending?.some((item) => item.course === course.course && item.componentType === type);
  const chosenCourse = selected && data?.schedule?.find((course) => course.course === selected.course);
  const chosenSlot = chosenCourse?.[selected.type];

  // The other groups of the chosen slot, with seats and clashes, loaded when a slot is picked.
  const [options, setOptions] = useState(null);
  const [optionsError, setOptionsError] = useState('');
  const [wanted, setWanted] = useState([]); // group numbers the student would accept
  const [previewNumber, setPreviewNumber] = useState(null);
  // Everything below is tied to the slot it was loaded for, so a stale result from a previous
  // selection (or from before a submit cleared it) is never rendered.
  const selectionKey = selected && chosenSlot ? `${selected.course}|${selected.type}` : null;
  useEffect(() => {
    setOptions(null); setOptionsError(''); setWanted([]); setPreviewNumber(null);
    if (!selectionKey) return undefined;
    let live = true;
    const [course, componentType] = selectionKey.split('|');
    call(`/api/slot-change-requests/options?${new URLSearchParams({ course, componentType })}`, onSessionExpired)
      .then((result) => { if (live) setOptions({ ...result, key: selectionKey }); })
      .catch((failure) => { if (live) setOptionsError(withReason('The other groups could not be loaded', failure)); });
    return () => { live = false; };
  }, [selectionKey, onSessionExpired]);
  const currentOptions = selectionKey && options?.key === selectionKey ? options : null;
  const alternatives = usableFirst(currentOptions?.alternatives);
  const usableCount = alternatives.filter((group) => group.hasSeats && group.clashFree).length;
  const previewGroup = alternatives.find((group) => group.groupNumber === previewNumber) ?? null;
  const previewCourses = previewGroup && data?.schedule
    ? data.schedule.map((course) => (course.course === selected.course ? { ...course, [selected.type]: { groupNumber: previewGroup.groupNumber, meetings: previewGroup.meetings } } : course))
    : data?.schedule ?? [];

  function toggleWanted(number) {
    const adding = !wanted.includes(number);
    setWanted(adding ? [...wanted, number] : wanted.filter((value) => value !== number));
    setPreviewNumber(adding ? number : wanted.filter((value) => value !== number).at(-1) ?? null);
  }

  async function submit(event) {
    event.preventDefault();
    if (!chosenSlot) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await call('/api/slot-change-requests', onSessionExpired, { method: 'POST', body: JSON.stringify({
        course: chosenCourse.course, componentType: selected.type, currentGroupNumber: chosenSlot.groupNumber,
        preferredGroupNumbers: alternatives.filter((group) => wanted.includes(group.groupNumber)).map((group) => group.groupNumber), preferenceNote: note,
      }) });
      setMessage(result.message ?? 'Slot-change request submitted.');
      setSelected(null); setNote(''); setHistoryPage(0);
      await load();
    } catch (failure) { setError(failure.message); } finally { setBusy(false); }
  }

  function withdraw(request) {
    askConfirm({
      tone: 'danger', icon: Undo2, eyebrow: 'Withdraw request',
      title: `Withdraw your ${request.courseCode} ${COMPONENT_LABEL[request.componentType].toLowerCase()} request?`,
      details: [['Current slot', slotText(request.currentSlot)], ['Submitted', formatDateTime(request.submittedAt)]],
      effects: [['kept', 'You keep your current slot.'], ['note', 'Your Advisor is told you withdrew it. You can send a new request while requests are open.']],
      confirmLabel: 'Withdraw request',
    }, async () => {
      setBusy(true); setError(''); setMessage('');
      try { await call(`/api/slot-change-requests/${request.id}/withdraw`, onSessionExpired, { method: 'POST' }); setMessage('Request withdrawn.'); await load(); }
      catch (failure) { setError(failure.message); } finally { setBusy(false); }
    });
  }

  const access = data?.window;
  // Request history, three cards per page (newest first).
  const pageCount = Math.max(1, Math.ceil((data?.requests?.length ?? 0) / HISTORY_PAGE_SIZE));
  const page = Math.min(historyPage, pageCount - 1);
  const pageRequests = (data?.requests ?? []).slice(page * HISTORY_PAGE_SIZE, (page + 1) * HISTORY_PAGE_SIZE);
  return (
    <section className="student-schedule-page sc-page">
      {confirmDialog}
      <div className="page-heading-row">
        <h1>Slot-change requests</h1>
        <Button variant="quiet" type="button" onClick={onBack}>Back to overview</Button>
      </div>
      <p className="sc-intro">Ask your Advisor to move one lecture, tutorial or lab to another group. Your schedule only changes if your Advisor approves.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      {message && <p className="sc-notice" role="status"><CircleCheck size={16} aria-hidden="true" /> {message}</p>}

      {!data ? (!error && <LoadingState label="Loading your requests" />) : <>
        {access.open ? (
          <p className="sc-window is-open"><CalendarClock size={18} aria-hidden="true" />
            <span>Requests are open{access.term ? ` for ${access.term.name}` : ''} until <strong>{formatDate(access.term?.advisingDeadline)}</strong>, the advising deadline.</span></p>
        ) : (
          <p className="sc-window"><Info size={18} aria-hidden="true" /><span>{access.reason}</span></p>
        )}

        {access.open && data.schedule && (
          <section className="sc-panel" aria-labelledby="sc-choose-heading">
            <h2 id="sc-choose-heading"><span className="sc-step">1</span> Choose the slot you want changed</h2>
            <ul className="sc-course-list">
              {data.schedule.map((course) => (
                <li key={course.course} className="sc-course-row">
                  <div className="sc-course-name"><strong>{course.courseCode}</strong><span>{course.courseName}</span></div>
                  <div className="sc-component-options">
                    {COMPONENTS.filter((type) => course[type]).map((type) => {
                      const pending = pendingFor(course, type);
                      const isChosen = selected?.course === course.course && selected?.type === type;
                      return (
                        <button key={type} type="button" className={`sc-component-option is-${type}`} aria-pressed={isChosen}
                          disabled={pending || busy} onClick={() => setSelected(isChosen ? null : { course: course.course, type })}>
                          <span className="sc-component-option-type">{COMPONENT_LABEL[type]} · Group {course[type].groupNumber}</span>
                          <span className="sc-component-option-time">{meetingsFor(course[type]).map((m) => meetingText(m, { room: false })).join(', ')}</span>
                          {pending && <span className="sc-component-option-flag">Request pending</span>}
                        </button>
                      );
                    })}
                  </div>
                </li>
              ))}
            </ul>

            {chosenSlot && (
              <form className="sc-request-form" onSubmit={submit}>
                <h2><span className="sc-step">2</span> Pick the groups you would move to</h2>
                <div className="sc-leaving">
                  <SlotCard slot={chosenSlot} label={`Leaving · ${chosenCourse.courseCode} ${COMPONENT_LABEL[selected.type].toLowerCase()}`} />
                  <p>Pick every group you would accept; your Advisor chooses one of them if they approve. Leave them all unpicked if any group that fits your schedule is fine.</p>
                </div>
                {optionsError ? <p className="form-error" role="alert">{optionsError}</p>
                  : !currentOptions ? <LoadingState label="Loading the other groups" />
                    : !alternatives.length ? <p className="sc-empty">{chosenCourse.courseCode} has no other {COMPONENT_LABEL[selected.type].toLowerCase()} groups this term, so this slot cannot be changed.</p> : <>
                      {!usableCount && <p className="sc-window is-warning"><Info size={18} aria-hidden="true" /><span>Every other group is full or clashes with your schedule right now. You can still ask; your Advisor can only approve if a seat opens up.</span></p>}
                      <div className="sc-alternatives" role="group" aria-label="Groups you would accept">
                        {alternatives.map((group) => (
                          <GroupOption key={group.groupNumber} group={group} multiple selected={wanted.includes(group.groupNumber)} busy={busy}
                            onToggle={() => toggleWanted(group.groupNumber)} />
                        ))}
                      </div>
                      <p className="sc-choice-summary" aria-live="polite">
                        {wanted.length ? <>You would accept <strong>{alternatives.filter((g) => wanted.includes(g.groupNumber)).map((g) => `Group ${g.groupNumber}`).join(', ')}</strong>.</> : 'No groups picked: any group that fits your schedule.'}
                      </p>
                    </>}

                <h2><span className="sc-step">3</span> Why do you need this change?</h2>
                <label htmlFor="sc-note" className="visually-hidden">Reason</label>
                <textarea id="sc-note" maxLength={500} rows={3} value={note}
                  placeholder="For example: I work on Tuesday mornings, or this lab is too late for my commute."
                  onChange={(event) => setNote(event.target.value)} />
                <span className="sc-counter">Optional, but it helps your Advisor decide · {note.length} / 500</span>
                <div className="sc-form-actions">
                  <Button variant="primary" type="submit" disabled={busy || !currentOptions || !alternatives.length}>{busy ? 'Submitting…' : 'Submit request'}</Button>
                  <Button variant="quiet" type="button" disabled={busy} onClick={() => { setSelected(null); setNote(''); }}>Cancel</Button>
                </div>
              </form>
            )}

            {previewGroup && <ScheduleComparison before={{ courses: data.schedule }} after={{ courses: previewCourses }}
              beforeLabel="Your current schedule" afterLabel={`If Group ${previewGroup.groupNumber} is approved`}
              note="Preview only: your schedule has not changed. If you select several acceptable groups, this compares the most recently selected group. Your Advisor chooses the final replacement and rechecks seats and clashes." />}
            <details className="sc-schedule-toggle" open={Boolean(previewGroup) || undefined}>
              <summary>{previewGroup ? `Your week with Group ${previewGroup.groupNumber}` : 'Show my weekly schedule'}</summary>
              <ScheduleGrid courses={previewCourses} highlight={chosenSlot ? { courseCode: chosenCourse.courseCode, type: selected.type } : null} />
            </details>
          </section>
        )}

        <section aria-labelledby="sc-mine-heading">
          <div className="sc-history-heading">
            <h2 id="sc-mine-heading" className="sc-section-heading">My requests {data.requests.length > 0 && <span className="sc-count">{data.requests.length}</span>}</h2>
            {pageCount > 1 && (
              <nav className="sc-history-pager" aria-label="My requests pages">
                <span aria-live="polite">Page {page + 1} of {pageCount}</span>
                <button type="button" className="sc-pager-arrow" aria-label="Newer requests" title="Newer requests" disabled={page === 0}
                  onClick={() => setHistoryPage(page - 1)}><ChevronLeft size={18} aria-hidden="true" /></button>
                <button type="button" className="sc-pager-arrow" aria-label="Older requests" title="Older requests" disabled={page >= pageCount - 1}
                  onClick={() => setHistoryPage(page + 1)}><ChevronRight size={18} aria-hidden="true" /></button>
              </nav>
            )}
          </div>
          {!data.requests.length ? <p className="sc-empty">You have not asked for any slot changes.</p> : (
            <ul className="sc-request-cards">
              {pageRequests.map((request) => (
                <li key={String(request.id)} className={`sc-request-card is-${request.status}`}>
                  <header>
                    <h3>{request.courseCode} <ComponentTag type={request.componentType} /></h3>
                    <StatusPill status={request.status} />
                  </header>
                  {request.status === 'approved' && request.response?.replacementSlot
                    ? <SlotMove from={request.currentSlot} to={request.response.replacementSlot} />
                    : <SlotCard slot={request.currentSlot} label={request.status === 'pending' ? 'Asking to change' : 'Slot'} />}
                  {request.status !== 'approved' && (
                    <p className="sc-would-accept"><span>Would accept</span>
                      {request.preferredGroups?.length ? request.preferredGroups.map((group) => (
                        <span key={group.groupNumber} className="sc-chip" title={slotText(group)}>Group {group.groupNumber}</span>
                      )) : <span className="sc-chip is-any">Any group that fits</span>}
                    </p>
                  )}
                  {request.preferenceNote && <blockquote className="sc-quote"><span>Your reason</span>{request.preferenceNote}</blockquote>}
                  <ol className="sc-timeline">
                    <li>Submitted {formatDateTime(request.submittedAt)}</li>
                    {request.status === 'pending' && <li className="is-waiting">Waiting for your Advisor</li>}
                    {request.withdrawnAt && <li>Withdrawn {formatDateTime(request.withdrawnAt)}</li>}
                    {request.response && (
                      <li>{request.status === 'approved' ? 'Approved' : 'Rejected'} by {request.response.respondedByName ?? 'staff'} {formatDateTime(request.response.respondedAt)}</li>
                    )}
                  </ol>
                  {request.response?.note && <blockquote className="sc-quote"><span>Response</span>{request.response.note}</blockquote>}
                  {request.status === 'pending' && (
                    <div className="sc-card-actions">
                      <Button variant="danger-outline" type="button" disabled={busy} onClick={() => withdraw(request)}>Withdraw request</Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </>}
    </section>
  );
}
