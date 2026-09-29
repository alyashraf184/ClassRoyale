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
  const [user, setUser] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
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

  return (
    <main className="page-shell">
      <header className="topbar">
        <a className="wordmark" href="/" aria-label="Batates home">batates<span>.</span></a>
        <div className="portal-label">
          <span className={`service-indicator ${apiAvailable ? 'is-online' : 'is-offline'}`} />
          <span>GUC UNIVERSITY SCHEDULE</span>
        </div>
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
