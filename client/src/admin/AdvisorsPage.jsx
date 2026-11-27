import useNavigationState from '../hooks/useNavigationState.js';
import Button from '../components/Button.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import { UserX } from 'lucide-react';
import { useEffect, useState } from 'react';
import LoadingState from '../components/LoadingState.jsx';
import AccountStatus from '../components/AccountStatus.jsx';

const normalizeEmail = (value) => value.trim().toLowerCase();
const validEmail = (value) => value.length <= 254 && /^[^\s@]+@guc\.edu\.eg$/.test(value);

export default function AdvisorsPage({ onSessionExpired }) {
  const [advisors, setAdvisors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [isAdding, setIsAdding] = useNavigationState(false);
  const [isRemoving, setIsRemoving] = useNavigationState(false);
  const [email, setEmail] = useState('');
  const [lookup, setLookup] = useState(null);
  const [lookupState, setLookupState] = useState('idle');
  const [lookupError, setLookupError] = useState('');
  const [lookupAttempt, setLookupAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [emailNotifications, setEmailNotifications] = useState([]);
  const [emailError, setEmailError] = useState('');
  const [retryingEmail, setRetryingEmail] = useState(null);
  const normalizedEmail = normalizeEmail(email);
  const isManaging = isAdding || isRemoving;

  async function loadEmailNotifications(signal) {
    try {
      const response = await fetch('/api/advisors/email-notifications', { credentials: 'include', signal });
      if (response.status === 401) return onSessionExpired();
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Membership emails could not be loaded.');
      setEmailNotifications(result.notifications);
    } catch (error) {
      if (error.name !== 'AbortError') setEmailError(error.message);
    }
  }

  async function retryMembershipEmail(id) {
    setRetryingEmail(id);
    setEmailError('');
    try {
      const response = await fetch(`/api/advisors/email-notifications/${id}/retry`, { method: 'POST', credentials: 'include' });
      if (response.status === 401) return onSessionExpired();
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'The email could not be retried.');
      if (result.notification.status === 'failed') setEmailError('The email could not be sent. Check the server mail settings and try again.');
      else setNotice('Membership notification email sent.');
    } catch (error) {
      setEmailError(error.message);
    } finally {
      await loadEmailNotifications();
      setRetryingEmail(null);
    }
  }

  async function loadAdvisors(signal) {
    setLoading(true);
    setListError('');
    try {
      const response = await fetch('/api/advisors', { credentials: 'include', signal });
      if (response.status === 401) return onSessionExpired();
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Advisors could not be loaded.');
      setAdvisors(result.advisors);
    } catch (error) {
      if (error.name !== 'AbortError') setListError(error.message);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void loadAdvisors(controller.signal);
    void loadEmailNotifications(controller.signal);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!isManaging || !validEmail(normalizedEmail)) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLookupState('loading');
      try {
        const response = await fetch(`/api/advisors/lookup?${new URLSearchParams({ email: normalizedEmail })}`, {
          credentials: 'include', signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (response.status === 401) return onSessionExpired();
        const result = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) throw new Error(result.error || 'The advisor could not be found.');
        setLookup(result.advisor);
        setLookupState('found');
      } catch (error) {
        if (error.name !== 'AbortError' && !controller.signal.aborted) {
          setLookupError(error.message);
          setLookupState('error');
        }
      }
    }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [email, isManaging, lookupAttempt]);

  function changeEmail(value) {
    setEmail(value);
    setLookup(null);
    setLookupState('idle');
    setLookupError('');
    setFormError('');
  }

  const currentAdvisor = lookup?.email === normalizedEmail ? lookup : null;
  const canAdd = currentAdvisor
    && (currentAdvisor.isActive || currentAdvisor.canRestoreMembership)
    && !currentAdvisor.inAdvisingSystem
    && !saving;
  const canRemove = currentAdvisor?.inAdvisingSystem && !saving;

  const [confirmingRemoval, setConfirmingRemoval] = useState(false);

  function closeForm() {
    setIsAdding(false);
    setIsRemoving(false);
    changeEmail('');
  }

  function openRemove(advisor) {
    setIsAdding(false);
    setIsRemoving(true);
    setNotice('');
    changeEmail(advisor?.email || '');
  }

  async function addAdvisor(event) {
    event?.preventDefault();
    if (!(isRemoving ? canRemove : canAdd)) return;
    // Removal is confirmed in a dialog first.
    if (isRemoving && !confirmingRemoval) { setConfirmingRemoval(true); return; }
    setConfirmingRemoval(false);
    setSaving(true);
    setFormError('');
    try {
      const response = await fetch(isRemoving ? '/api/advisors/remove' : '/api/advisors', {
        method: isRemoving ? 'PATCH' : 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normalizedEmail }),
      });
      if (response.status === 401) return onSessionExpired();
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `The advisor could not be ${isRemoving ? 'removed' : 'added'}.`);
      setNotice(`${result.message}${result.emailNotification?.status === 'sent' ? ' Notification email sent.' : ''}`);
      setEmailError(result.emailNotification?.status === 'sent' ? '' : 'The membership change was saved, but its notification email could not be sent. Retry it below.');
      setAdvisors((current) => [...current.filter((advisor) => advisor.id !== result.advisor.id), ...(isRemoving ? [] : [result.advisor])]
        .sort((left, right) => left.fullName.localeCompare(right.fullName)));
      closeForm();
      void loadEmailNotifications();
    } catch (error) {
      setFormError(error.message);
    } finally {
      setSaving(false);
    }
  }

  const removalDialog = confirmingRemoval && currentAdvisor && (
    <ConfirmDialog icon={UserX} eyebrow="Remove advisor" title={`Remove ${currentAdvisor.fullName} as an advisor?`}
      details={[['GUC email', currentAdvisor.email], ['Advising students', currentAdvisor.assignedStudentCount]]}
      effects={[
        ['lost', 'Advisor access: their account becomes a Teaching Assistant account.'],
        ['lost', `${currentAdvisor.assignedStudentCount} advising student(s) become unassigned and need a new advisor.`],
        ['kept', 'They can still sign in, and every schedule and record they worked on is kept.'],
      ]}
      confirmLabel="Remove advisor" cancelLabel="Keep advisor"
      onDismiss={() => setConfirmingRemoval(false)}
      onConfirm={() => { void addAdvisor(); }} />
  );

  return (
    <div className="admin-panel">
      {removalDialog}
      <div className="admin-panel-heading">
        <h2>{isAdding ? 'Add an advisor' : isRemoving ? 'Remove an advisor' : 'Advisors'}</h2>
        {isManaging ? (
          <Button variant="quiet" type="button" disabled={saving}
            onClick={closeForm}>
            Cancel and go back to advisors
          </Button>
        ) : (
          <div className="admin-heading-actions">
          <Button variant="danger-outline" type="button" onClick={() => openRemove()}>Remove by email</Button>
          <Button variant="primary" type="button"
            onClick={() => { changeEmail(''); setNotice(''); setIsAdding(true); }}>
            Add advisor
          </Button>
          </div>
        )}
      </div>
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      {isManaging ? (
        <form className="admin-form advisor-form" onSubmit={addAdvisor}>
          <p className="admin-empty">Enter an existing Advisor or Teaching Assistant's GUC email. Their full name will appear before you {isRemoving ? 'remove' : 'add'} them.</p>
          <div className="admin-field">
            <label htmlFor="advisor-email">Advisor or TA GUC email</label>
            <input id="advisor-email" type="email" value={email} disabled={saving} required
              autoComplete="off" autoCapitalize="none" spellCheck="false"
              placeholder="name@guc.edu.eg" aria-describedby="advisor-lookup-status"
              onChange={(event) => changeEmail(event.target.value)} />
          </div>
          <div id="advisor-lookup-status" aria-live="polite" aria-atomic="true">
            {email && !validEmail(normalizedEmail) && <p className="field-error">Enter a valid email ending in @guc.edu.eg.</p>}
            {validEmail(normalizedEmail) && ['idle', 'loading'].includes(lookupState) && <p className="admin-empty" data-loading-placeholder>Looking up advisor…</p>}
            {lookupError && <p className="field-error">{lookupError}{' '}
              <Button type="button" onClick={() => {
                setLookupError(''); setLookupState('idle'); setLookupAttempt((current) => current + 1);
              }}>Try again</Button>
            </p>}
            {currentAdvisor && <>
              <dl className="detail-grid">
                <div><dt>Full name</dt><dd>{currentAdvisor.fullName}</dd></div>
                <div><dt>GUC email</dt><dd>{currentAdvisor.email}</dd></div>
              </dl>
              {isAdding && currentAdvisor.inAdvisingSystem && <p className="admin-empty">This advisor is already in the advising system.</p>}
              {isAdding && !currentAdvisor.isActive && !currentAdvisor.canRestoreMembership && <p className="field-error">This account is inactive. An Administrator must activate it before it can be added.</p>}
              {isAdding && currentAdvisor.isTeachingAssistant && currentAdvisor.isActive && !currentAdvisor.inAdvisingSystem && <p className="admin-notice">Adding this TA will promote their existing account to Advisor. Their email, password, and account history will be preserved.</p>}
              {isAdding && currentAdvisor.canRestoreMembership && <p className="admin-notice">Adding this former advisor will promote their active TA account back to Advisor. Previous student assignments will return only for students who have not been assigned another Advisor since removal.</p>}
              {isRemoving && !currentAdvisor.inAdvisingSystem && <p className="admin-empty">This advisor is not currently in the advising system.</p>}
              {isRemoving && currentAdvisor.inAdvisingSystem && <p className="advisor-removal-summary">
                Remove {currentAdvisor.fullName} from active advising? Their account will remain active but change to a Teaching Assistant account, so they can still sign in without Advisor access.
                {' '}{currentAdvisor.assignedStudentCount} advising student(s) will become unassigned. Their schedules and historical records will be retained.
              </p>}
            </>}
          </div>
          {formError && <p className="form-error" role="alert">{formError}</p>}
          <div className="admin-form-actions">
            <Button variant={isRemoving ? 'danger' : 'primary'} type="submit" disabled={!(isRemoving ? canRemove : canAdd)}>
              {saving ? (isRemoving ? 'Removing…' : 'Adding…') : (isRemoving ? 'Remove advisor…' : currentAdvisor?.isTeachingAssistant ? 'Promote TA and add as advisor' : currentAdvisor && !currentAdvisor.isActive ? 'Reactivate and restore advisor' : 'Add to advising system')}
            </Button>
            <Button variant="quiet" type="button" disabled={saving}
              onClick={closeForm}>Cancel</Button>
          </div>
        </form>
      ) : <>
        <p className="admin-empty">Advisors added to the advising system.</p>
        {listError && <p className="form-error" role="alert">{listError}{' '}
          <Button type="button" onClick={() => void loadAdvisors()}>Try again</Button>
        </p>}
        {loading ? <LoadingState label="Loading advisors" /> : advisors.length ? (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>Full name</th><th>GUC email</th><th>Account</th><th>Added</th><th scope="col" className="row-actions"><span className="visually-hidden">Actions</span></th></tr></thead>
              <tbody>{advisors.map((advisor) => <tr key={advisor.id}>
                <th scope="row">{advisor.fullName}</th><td>{advisor.email}</td>
                <td><AccountStatus active={advisor.isActive} /></td>
                <td>{new Date(advisor.addedAt).toLocaleString()}</td>
                <td className="row-actions"><Button variant="danger-outline" compact type="button" onClick={() => openRemove(advisor)}
                  aria-label={`Remove ${advisor.fullName}`}>Remove</Button></td>
              </tr>)}</tbody>
            </table>
          </div>
        ) : !listError && <p className="admin-empty">No advisors have been added yet. Use “Add advisor” to add the first one.</p>}
      </>}
      {!isManaging && (emailNotifications.length > 0 || emailError) && (
        <section className="advisor-email-section" aria-labelledby="advisor-emails-title">
          <div className="admin-panel-heading">
            <h3 id="advisor-emails-title">Membership emails awaiting delivery</h3>
            <Button variant="quiet" type="button" onClick={() => { setEmailError(''); void loadEmailNotifications(); }}>Refresh emails</Button>
          </div>
          {emailError && <p className="form-error" role="alert">{emailError}{' '}
            <Button variant="quiet" type="button" onClick={() => { setEmailError(''); void loadEmailNotifications(); }}>Refresh</Button>
          </p>}
          {emailNotifications.length > 0 && <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>Advisor</th><th>GUC email</th><th>Change</th><th>Date</th><th>Email status</th><th scope="col" className="row-actions"><span className="visually-hidden">Actions</span></th></tr></thead>
              <tbody>{emailNotifications.map((notification) => <tr key={notification.id}>
                <th scope="row">{notification.fullName}</th><td>{notification.email}</td>
                <td>{notification.action === 'added' ? 'Added' : 'Removed'}</td>
                <td>{new Date(notification.performedAt).toLocaleString()}</td>
                <td>{notification.status === 'failed' ? 'Failed' : notification.status === 'sending' ? 'Sending' : 'Pending'}</td>
                <td className="row-actions"><Button compact type="button" disabled={!notification.canRetry || Boolean(retryingEmail)}
                  onClick={() => void retryMembershipEmail(notification.id)}>
                  {retryingEmail === notification.id ? 'Sending…' : 'Retry email'}
                </Button></td>
              </tr>)}</tbody>
            </table>
          </div>}
        </section>
      )}
    </div>
  );
}
