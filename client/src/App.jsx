import { useEffect, useState } from 'react';

function roleLabel(role) {
  return role
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export default function App() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authView, setAuthView] = useState('login');
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetMessage, setResetMessage] = useState('');
  const [user, setUser] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [apiAvailable, setApiAvailable] = useState(true);

  useEffect(() => {
    const controller = new AbortController();

    async function restoreSession() {
      try {
        const response = await fetch('/api/auth/me', {
          credentials: 'include',
          signal: controller.signal,
        });

        if (response.status === 401) {
          setApiAvailable(true);
          return;
        }

        if (!response.ok) throw new Error('Unable to check the current session.');

        const result = await response.json();
        setUser(result.user);
        setApiAvailable(true);
      } catch (error) {
        if (error.name !== 'AbortError') setApiAvailable(false);
      } finally {
        if (!controller.signal.aborted) setIsCheckingSession(false);
      }
    }

    restoreSession();
    return () => controller.abort();
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMessage('');
    setIsSubmitting(true);

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, password }),
      });
      const result = await response.json();

      if (!response.ok) {
        setErrorMessage(result.error ?? 'Unable to sign in. Check your details and try again.');
        return;
      }

      setUser(result.user);
      setPassword('');
      setApiAvailable(true);
    } catch {
      setApiAvailable(false);
      setErrorMessage('The sign-in service is unavailable. Please try again shortly.');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleLogout() {
    setErrorMessage('');
    setIsLoggingOut(true);

    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });

      if (!response.ok) throw new Error('Logout request failed.');

      setUser(null);
      setEmail('');
      setPassword('');
    } catch {
      setErrorMessage('Unable to log out. Please try again.');
    } finally {
      setIsLoggingOut(false);
    }
  }

  async function requestPasswordReset(event) {
    event.preventDefault();
    setErrorMessage('');
    setIsSubmitting(true);

    try {
      const response = await fetch('/api/auth/password-reset/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resetEmail }),
      });
      const result = await response.json();

      if (!response.ok) {
        setErrorMessage(result.error ?? 'Unable to send a verification code. Try again later.');
        return;
      }

      setResetMessage(result.message);
      setAuthView('confirm-reset');
    } catch {
      setApiAvailable(false);
      setErrorMessage('The sign-in service is unavailable. Please try again shortly.');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function confirmPasswordReset(event) {
    event.preventDefault();
    setErrorMessage('');

    if (newPassword !== confirmPassword) {
      setErrorMessage('The passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch('/api/auth/password-reset/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resetEmail, code: resetCode, newPassword }),
      });
      const result = await response.json();

      if (!response.ok) {
        setErrorMessage(result.error ?? 'Unable to verify the code. Request a new one and try again.');
        return;
      }

      setResetMessage(result.message);
      setResetCode('');
      setNewPassword('');
      setConfirmPassword('');
      setAuthView('reset-complete');
    } catch {
      setApiAvailable(false);
      setErrorMessage('The sign-in service is unavailable. Please try again shortly.');
    } finally {
      setIsSubmitting(false);
    }
  }

  function returnToLogin() {
    setAuthView('login');
    setErrorMessage('');
    setResetMessage('');
    setResetCode('');
    setNewPassword('');
    setConfirmPassword('');
  }

  return (
    <main className="page-shell">
      <header className="topbar">
        <a className="wordmark" href="/" aria-label="Batates home">batates<span>.</span></a>
        {user ? (
          <details className="account-menu">
            <summary aria-label={`Account menu for ${user.fullName}`}>
              <span className="account-avatar" aria-hidden="true">
                {user.fullName.trim().charAt(0).toUpperCase()}
              </span>
              <span className="account-name">{user.fullName}</span>
              <span className="account-chevron" aria-hidden="true" />
            </summary>
            <div className="account-dropdown">
              <button type="button" onClick={handleLogout} disabled={isLoggingOut}>
                {isLoggingOut ? 'Logging out…' : 'Log out'}
              </button>
            </div>
          </details>
        ) : (
          <div className="portal-label">
            <span className={`service-indicator ${apiAvailable ? 'is-online' : 'is-offline'}`} />
            <span>GUC UNIVERSITY SCHEDULE</span>
          </div>
        )}
      </header>

      <section className="login-layout" aria-labelledby="page-title">
        <div className="welcome-panel">
          <p className="eyebrow">ADVISING PORTAL · GUC</p>
          <h1 id="page-title">Make room<br />for what’s next.</h1>
          <p className="welcome-copy">Your schedule and advising experience, gathered in one place.</p>
          <div className="welcome-rule" aria-hidden="true">
            <span>PLAN</span><span>·</span><span>ADVISE</span><span>·</span><span>PROGRESS</span>
          </div>
        </div>

        <section className="login-panel" aria-labelledby="login-title">
          {isCheckingSession ? (
            <div className="session-loading" role="status">Checking your session…</div>
          ) : user ? (
            <div className="signed-in-state" role="status">
              <p className="section-label">SIGNED IN</p>
              <h2 id="login-title">Welcome, {user.fullName}.</h2>
              <p className="signed-in-email">{user.email}</p>
              <span className="role-label">{roleLabel(user.role)}</span>
              {errorMessage && <p className="form-error" role="alert">{errorMessage}</p>}
            </div>
          ) : authView === 'request-reset' ? (
            <>
              <p className="section-label">ACCOUNT RECOVERY</p>
              <h2 id="login-title">Forgot password?</h2>
              <p className="form-intro">Enter your GUC email and we’ll send a one-time verification code if the account is active.</p>

              <form className="login-form" onSubmit={requestPasswordReset}>
                <label htmlFor="reset-email">GUC email</label>
                <input
                  id="reset-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck="false"
                  value={resetEmail}
                  onChange={(event) => setResetEmail(event.target.value)}
                  required
                />
                {errorMessage && <p className="form-error" role="alert">{errorMessage}</p>}
                <button className="submit-button" type="submit" disabled={isSubmitting}>
                  {isSubmitting ? 'Sending code…' : 'Send verification code'}
                </button>
              </form>

              <p className="domain-note">In local testing, the code is sent to the configured test inbox.</p>
              <button className="text-button" type="button" onClick={returnToLogin}>Back to sign in</button>
            </>
          ) : authView === 'confirm-reset' ? (
            <>
              <p className="section-label">VERIFY YOUR EMAIL</p>
              <h2 id="login-title">Choose a new password</h2>
              <p className="form-intro">{resetMessage} Check your inbox for the six-digit code.</p>

              <form className="login-form" onSubmit={confirmPasswordReset}>
                <label htmlFor="reset-code">One-time code</label>
                <input
                  id="reset-code"
                  name="one-time-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  value={resetCode}
                  onChange={(event) => setResetCode(event.target.value.replace(/\D/g, ''))}
                  required
                />

                <label htmlFor="new-password">New password</label>
                <input
                  id="new-password"
                  name="new-password"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  required
                />

                <label htmlFor="confirm-password">Confirm new password</label>
                <input
                  id="confirm-password"
                  name="confirm-password"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  required
                />

                {errorMessage && <p className="form-error" role="alert">{errorMessage}</p>}
                <button className="submit-button" type="submit" disabled={isSubmitting}>
                  {isSubmitting ? 'Updating password…' : 'Update password'}
                </button>
              </form>

              <button
                className="text-button"
                type="button"
                onClick={() => {
                  setErrorMessage('');
                  setAuthView('request-reset');
                }}
              >
                Request a new code
              </button>
            </>
          ) : authView === 'reset-complete' ? (
            <div className="reset-complete" role="status">
              <p className="section-label">PASSWORD UPDATED</p>
              <h2 id="login-title">You’re all set.</h2>
              <p className="form-intro">{resetMessage}</p>
              <button className="submit-button" type="button" onClick={returnToLogin}>Back to sign in</button>
            </div>
          ) : (
            <>
              <p className="section-label">ACCOUNT ACCESS</p>
              <h2 id="login-title">Sign in</h2>
              <p className="form-intro">Use the GUC email and password associated with your account.</p>

              <form className="login-form" onSubmit={handleSubmit}>
                <label htmlFor="email">GUC email</label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck="false"
                  placeholder="name@student.guc.edu.eg"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />

                <label htmlFor="password">Password</label>
                <input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />

                {errorMessage && <p className="form-error" role="alert">{errorMessage}</p>}

                <button className="submit-button" type="submit" disabled={isSubmitting}>
                  {isSubmitting ? 'Signing in…' : 'Sign in'}
                </button>
              </form>

              <button
                className="text-button forgot-password"
                type="button"
                onClick={() => {
                  setResetEmail(email);
                  setErrorMessage('');
                  setAuthView('request-reset');
                }}
              >
                Forgot password?
              </button>

              <p className="domain-note">Students use @student.guc.edu.eg · Staff use @guc.edu.eg</p>
            </>
          )}
        </section>
      </section>

      <footer className="footer">
        <span>GERMAN UNIVERSITY IN CAIRO</span>
        <span>STUDENT &amp; ADVISING SERVICES</span>
      </footer>
    </main>
  );
}
