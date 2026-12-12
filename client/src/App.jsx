import Button from './components/Button.jsx';
import { withReason } from './utils/apiErrors.js';
import StudentExtraHoursPaymentPanel from './advising/StudentExtraHoursPaymentPanel.jsx';
import useNavigationState, { animatePress, transitionNavigation } from './hooks/useNavigationState.js';
import ExtraHoursRequestPanel from './advising/ExtraHoursRequestPanel.jsx';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Bell, Check, Moon, Sun } from 'lucide-react';
import MyGraduationPlansPage from './academic/MyGraduationPlansPage.jsx';
import StudentGraduationPlanPage from './academic/StudentGraduationPlanPage.jsx';
import StudentExitExamStatusPage from './academic/StudentExitExamStatusPage.jsx';
import StaffWorkspace, { canonicalPath, hasStaffWorkspace } from './admin/StaffWorkspace.jsx';
import AdvisingStudentsPage from './advising/AdvisingStudentsPage.jsx';
import StudentSchedulePage from './StudentSchedulePage.jsx';
import SwapRequestsPage from './swaps/SwapRequestsPage.jsx';
import StudentSlotChangePage from './slotchange/StudentSlotChangePage.jsx';
import StaffSlotChangePage from './slotchange/StaffSlotChangePage.jsx';
import AcademicHistoryView from './academic/AcademicHistoryView.jsx';
import WalletPage from './wallet/WalletPage.jsx';
import PasswordInput from './components/PasswordInput.jsx';
import CalendarConnectionPanel from './CalendarConnectionPanel.jsx';
import LoadingState from './components/LoadingState.jsx';
import NotificationBadge from './components/NotificationBadge.jsx';
import HomeOverview from './components/HomeOverview.jsx';
import WorkspaceNav from './components/WorkspaceNav.jsx';
import DeadlineRescuePage from './deadlines/DeadlineRescuePage.jsx';
import AdvisorPriorityPage from './priority/AdvisorPriorityPage.jsx';
import SemesterSandboxPage from './sandbox/SemesterSandboxPage.jsx';
import PlannerArtwork from './components/PlannerArtwork.jsx';
import StudyBackground from './components/StudyBackground.jsx';
import useLoadingReveal from './hooks/useLoadingReveal.js';
import MajorBadge from './components/MajorBadge.jsx';
import { StandingBadge, StatusBadge } from './components/StatusBadge.jsx';

const SchedulingPreferencesPage = lazy(() => import('./preferences/SchedulingPreferencesPage.jsx'));
const LOGIN_RETRY_LIMIT = 3;

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function roleLabel(role) {
  return role
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

// Every role lands on its Overview after signing in; the overview links on to each role's tools.
function signedInView() {
  return 'home';
}

function notificationDate(value) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function NotificationItem({
  notification,
  onToggleRead,
  updating,
  showToggle = true,
}) {
  return (
    <article
      className={`notification-item ${
        notification.isRead ? 'is-read' : 'is-unread'
      }`}
    >
      <div className="notification-item-copy">
        <div className="notification-item-heading">
          <h3>{notification.title}</h3>
          <time dateTime={notification.createdAt}>
            {notificationDate(notification.createdAt)}
          </time>
        </div>

        <p>{notification.message}</p>
      </div>

      {showToggle && (
        // One icon that changes shape: a sealed envelope while unread, opened once read.
        <button
          type="button"
          className="notification-read-mark"
          aria-pressed={notification.isRead}
          disabled={updating}
          title={notification.isRead ? 'Mark as unread' : 'Mark as read'}
          aria-label={`${
            notification.isRead ? 'Mark as unread' : 'Mark as read'
          }: ${notification.title}`}
          onClick={() => onToggleRead(notification._id, !notification.isRead)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path className="envelope-line envelope-body" d="M3 9v9a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9" />
            <path className="envelope-line envelope-top" d="M3 9h18" />
            <path className="envelope-line envelope-pocket" d="M3 9l9 6 9-6" />
            <path className="envelope-line envelope-flap" d="M3 9l9 6 9-6" />
          </svg>
        </button>
      )}
    </article>
  );
}

export default function App() {
  const [theme, setTheme] = useState(() => {
    try {
      const saved = window.localStorage.getItem('classroyale-theme');
      if (saved === 'dark' || saved === 'light') return saved;
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem('classroyale-theme', theme);
    } catch { /* Remembering the theme is optional (some private windows block storage); it still applies. */ }
    document.querySelector('meta[name="theme-color"]')?.setAttribute(
      'content',
      theme === 'dark' ? '#171419' : '#f8f6f0'
    );
  }, [theme]);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authView, setAuthView] = useNavigationState('login');

  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetMessage, setResetMessage] = useState('');

  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);

  const [currentPath, changePath] = useState('home');
  const [currentView, currentTab] = currentPath.split('/');

  // Paths are "view" or "view/tab" (staff pages with tabs); old addresses map to their new home.
  function setCurrentView(path) {
    const target = canonicalPath(user?.role, path);
    const hash = `#/${target}`;
    if (window.location.hash !== hash) window.history.pushState(null, '', hash);
    transitionNavigation(() => changePath(target));
  }

  function enterSession(account, restore = false) {
    const restored = restore && window.location.hash.match(/^#\/([\w-]+(?:\/[\w-]+)?)$/)?.[1];
    const destination = canonicalPath(account.role, restored || signedInView(account));
    window.history.replaceState(null, '', `#/${destination}`);
    transitionNavigation(() => { setUser(account); changePath(destination); });
  }

  const clearSession = useCallback(() => {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    setAuthView('login');
    setLoginSuccess(false);
    transitionNavigation(() => { setUser(null); setProfile(null); changePath('home'); });
  }, [setAuthView]);

  const [errorMessage, setErrorMessage] = useState('');
  const [profileError, setProfileError] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loginSuccess, setLoginSuccess] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isLoadingProfile, setIsLoadingProfile] = useState(false);
  const [isCheckingSession, setIsCheckingSession] = useState(true);

  const [apiAvailable, setApiAvailable] = useState(true);

  const [recentNotifications, setRecentNotifications] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const [notificationError, setNotificationError] = useState('');
  const [isLoadingNotifications, setIsLoadingNotifications] =
    useState(false);

  const [updatingNotificationId, setUpdatingNotificationId] =
    useState(null);
  const [calendarMessage, setCalendarMessage] = useState('');

  const shellRef = useRef(null);
  useLoadingReveal(shellRef);
  const accountMenuRef = useRef(null);
  const notificationMenuRef = useRef(null);

  useEffect(() => {
    if (!user) return;
    const fromHistory = () => {
      const path = canonicalPath(user.role, window.location.hash.slice(2) || signedInView(user));
      setAuthView('login');
      transitionNavigation(() => changePath(path));
    };
    window.addEventListener('hashchange', fromHistory);
    return () => window.removeEventListener('hashchange', fromHistory);
  }, [user, setAuthView]);

  const previousScreen = useRef('');
  useEffect(() => {
    const screen = [user?.role, currentView, authView].join('/');
    if (previousScreen.current && previousScreen.current !== screen) {
      window.scrollTo({ top: 0, behavior: 'instant' });
      const region = document.getElementById('workspace-content');
      if (!region?.contains(document.activeElement)) region?.focus({ preventScroll: true });
    }
    previousScreen.current = screen;
  }, [currentView, authView, user?.role]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const calendar = params.get('calendar');
    if (calendar === 'connected') {
      setCalendarMessage('Google Calendar connected and synchronized.');
      window.history.replaceState({}, '', window.location.pathname);
    } else if (calendar === 'error') {
      setCalendarMessage(`Google Calendar connection failed: ${params.get('message') || 'Google didn’t say why. Try connecting again.'}`);
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  useEffect(() => {
    const menus = [accountMenuRef, notificationMenuRef];
    function dismissOutside(event) {
      for (const ref of menus) {
        if (ref.current?.open && !ref.current.contains(event.target)) {
          ref.current.open = false;
        }
      }
    }
    function dismissOnEscape(event) {
      if (event.key !== 'Escape') return;
      for (const ref of menus) {
        if (ref.current?.open) {
          ref.current.open = false;
          ref.current.querySelector('summary')?.focus();
        }
      }
    }
    document.addEventListener('pointerdown', dismissOutside, true);
    document.addEventListener('focusin', dismissOutside);
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside, true);
      document.removeEventListener('focusin', dismissOutside);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, []);

  async function loadNotifications({ recent = false } = {}) {
    if (!user) return;

    setIsLoadingNotifications(true);
    setNotificationError('');

    try {
      const url = recent
        ? '/api/notifications?limit=5'
        : '/api/notifications';

      const response = await fetch(url, {
        credentials: 'include',
      });

      const result = await response.json();

      if (response.status === 401) {
        clearSession();
        return;
      }

      if (!response.ok) {
        throw new Error(
          result.error ?? 'Unable to load notifications.'
        );
      }

      if (recent) {
        setRecentNotifications(result.notifications);
      } else {
        setNotifications(result.notifications);
      }

      setUnreadCount(result.unreadCount);
    } catch (failure) {
      setNotificationError(withReason('Notifications could not be loaded', failure));
    } finally {
      setIsLoadingNotifications(false);
    }
  }

  async function toggleNotificationRead(notificationId, isRead) {
    setUpdatingNotificationId(notificationId);
    setNotificationError('');

    try {
      const response = await fetch(
        `/api/notifications/${notificationId}/read-state`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
          },
          credentials: 'include',
          body: JSON.stringify({ isRead }),
        }
      );

      const result = await response.json();

      if (response.status === 401) {
        clearSession();
        return;
      }

      if (!response.ok) {
        throw new Error(
          result.error ?? 'Unable to update notification.'
        );
      }

      const updateItem = (items) =>
        items.map((item) =>
          item._id === notificationId
            ? result.notification
            : item
        );

      setRecentNotifications(updateItem);
      setNotifications(updateItem);
      setUnreadCount(result.unreadCount);
    } catch (failure) {
      setNotificationError(withReason('The read status could not be updated', failure));
    } finally {
      setUpdatingNotificationId(null);
    }
  }

  function openAllNotifications() {
    if (notificationMenuRef.current) {
      notificationMenuRef.current.open = false;
    }

    if (currentView === 'notifications') void loadNotifications();
    else goToWorkspace('notifications');
  }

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

        if (!response.ok) {
          throw new Error(
            'Unable to check the current session.'
          );
        }

        const result = await response.json();

        enterSession(result.user, true);
        setApiAvailable(true);
      } catch (error) {
        if (error.name !== 'AbortError') {
          setApiAvailable(false);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsCheckingSession(false);
        }
      }
    }

    restoreSession();

    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!user) {
      setRecentNotifications([]);
      setNotifications([]);
      setUnreadCount(0);
      return;
    }

    void loadNotifications({ recent: true });
  }, [user]);

  async function handleSubmit(event) {
    event.preventDefault();

    setErrorMessage('');
    setLoginSuccess(false);
    setIsSubmitting(true);

    try {
      let response;
      for (let attempt = 0; attempt <= LOGIN_RETRY_LIMIT; attempt += 1) {
        response = await fetch('/api/auth/login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          credentials: 'include',
          body: JSON.stringify({
            email,
            password,
          }),
        });

        if (response.status !== 503 || attempt === LOGIN_RETRY_LIMIT) break;

        const retryAfterSeconds = Number(response.headers.get('Retry-After'));
        await wait(Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
          ? retryAfterSeconds * 1000
          : 500 * (attempt + 1));
      }

      const result = await response.json();

      if (!response.ok) {
        setApiAvailable(![502, 503, 504].includes(response.status));
        setErrorMessage(
          result.error ??
            'Unable to sign in. Check your details and try again.'
        );

        return;
      }

      setLoginSuccess(true);
      await wait(650);
      enterSession(result.user);
      setPassword('');
      setApiAvailable(true);
    } catch (failure) {
      setApiAvailable(false);

      setErrorMessage(withReason('Signing in failed', failure));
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

      if (!response.ok) {
        throw new Error('Logout request failed.');
      }

      clearSession();

      setNotifications([]);
      setRecentNotifications([]);

      setUnreadCount(0);

      setEmail('');
      setPassword('');
    } catch (failure) {
      setErrorMessage(withReason('Logging out failed', failure));
    } finally {
      setIsLoggingOut(false);
    }
  }

  function goToWorkspace(view) {
    setAuthView('login');
    setCurrentView(view);
  }

  function openProfile() {
    if (accountMenuRef.current) {
      accountMenuRef.current.open = false;
    }

    if (currentView === 'profile') void loadProfile();
    else goToWorkspace('profile');
  }

  useEffect(() => {
    if (!user) return;
    if (currentView === 'profile') void loadProfile();
    if (currentView === 'notifications') void loadNotifications();
  }, [currentView, user]);

  async function loadProfile() {
    setProfile(null);
    setProfileError('');

    setIsLoadingProfile(true);

    try {
      const response = await fetch('/api/profile/me', {
        credentials: 'include',
      });

      const result = await response.json();

      if (response.status === 401) {
        clearSession();
        return;
      }

      if (!response.ok) {
        throw new Error(
          result.error ?? 'Unable to load your profile.'
        );
      }

      setProfile(result.profile);
    } catch (failure) {
      setProfileError(withReason('Your profile could not be loaded', failure));
    } finally {
      setIsLoadingProfile(false);
    }
  }

  function startProfilePasswordChange() {
    if (accountMenuRef.current) {
      accountMenuRef.current.open = false;
    }

    setResetEmail(profile.email);

    setResetMessage('');
    setResetCode('');

    setNewPassword('');
    setConfirmPassword('');

    setErrorMessage('');

    setCurrentView('home');
    setAuthView('request-reset');
  }

  async function requestPasswordReset(event) {
    event.preventDefault();

    setErrorMessage('');
    setIsSubmitting(true);

    try {
      const response = await fetch(
        '/api/auth/password-reset/request',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            email: resetEmail,
          }),
        }
      );

      const result = await response.json();

      if (!response.ok) {
        setErrorMessage(
          result.error ??
            'Unable to send a verification code. Try again later.'
        );

        return;
      }

      setResetMessage(result.message);
      setAuthView('confirm-reset');
    } catch (failure) {
      setApiAvailable(false);

      setErrorMessage(withReason('The verification code could not be sent', failure));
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
      const response = await fetch(
        '/api/auth/password-reset/confirm',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            email: resetEmail,
            code: resetCode,
            newPassword,
          }),
        }
      );

      const result = await response.json();

      if (!response.ok) {
        setErrorMessage(
          result.error ??
            'Unable to verify the code. Request a new one and try again.'
        );

        return;
      }

      setResetMessage(result.message);

      setResetCode('');
      setNewPassword('');
      setConfirmPassword('');

      setAuthView('reset-complete');
    } catch (failure) {
      setApiAvailable(false);

      setErrorMessage(withReason('The password could not be reset', failure));
    } finally {
      setIsSubmitting(false);
    }
  }

  function returnToLogin() {
    setErrorMessage('');
    setResetMessage('');

    setResetCode('');
    setNewPassword('');
    setConfirmPassword('');

    setAuthView('login');

    if (user) setCurrentView(profile ? 'profile' : 'home');
  }

  return (
    <div ref={shellRef} onClickCapture={animatePress} className={`page-shell ${user ? 'page-shell-authenticated' : 'page-shell-guest'}`}>
      <StudyBackground />
      <a className="skip-link" href="#workspace-content" onClick={(event) => {
        event.preventDefault();
        document.getElementById('workspace-content')?.focus();
      }}>Skip to content</a>
      <header className="topbar">
        <a className="wordmark" href={user ? '#/home' : '/'} aria-label="ClassRoyale home"
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            if (user) goToWorkspace('home');
            else returnToLogin();
          }}>
          {/* Signed out, the logo sits on the plum welcome panel, so it uses the light version. */}
          <img
            src={user
              ? (theme === 'dark' ? '/classroyale-logo-light.png' : '/classroyale-logo.png')
              : '/classroyale-logo-light.png'}
            alt="ClassRoyale"
            width="176"
            height="38"
          />
        </a>

        {user ? (
          <div className="topbar-actions">
            <button
              type="button"
              className="theme-switch"
              role="switch"
              aria-checked={theme === 'dark'}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              title={`${theme === 'dark' ? 'Light' : 'Dark'} mode`}
              onClick={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')}
            >
              <span className="theme-switch-track" aria-hidden="true">
                <Sun className="theme-switch-sun" size={13} strokeWidth={2} />
                <span className="theme-switch-thumb" />
                <Moon className="theme-switch-moon" size={13} strokeWidth={2} />
              </span>
            </button>

            <details
              className="notification-menu"
              ref={notificationMenuRef}
            >
              <summary
                className="notification-trigger"
                aria-label={`Notifications${
                  unreadCount
                    ? `, ${unreadCount} unread`
                    : ''
                }`}
                onClick={() => {
                  if (!notificationMenuRef.current?.open) {
                    void loadNotifications({
                      recent: true,
                    });
                  }
                }}
              >
                <Bell
                  size={19}
                  strokeWidth={1.8}
                  aria-hidden="true"
                />

                <NotificationBadge count={unreadCount} />
              </summary>

              <section
                className="notification-dropdown"
                aria-label="Recent notifications"
              >
                <div className="notification-dropdown-heading">
                  <h2>Recent notifications</h2>
                  <span>{unreadCount} unread</span>
                </div>

                {notificationError && (
                  <p
                    className="notification-error"
                    role="alert"
                  >
                    {notificationError}
                  </p>
                )}

                {isLoadingNotifications ? (
                  <p
                    key="loading"
                    data-loading-placeholder
                    className="notification-empty"
                    role="status"
                  >
                    Loading notifications…
                  </p>
                ) : recentNotifications.length ? (
                  <div className="notification-preview-list">
                    {recentNotifications.map(
                      (notification) => (
                        <NotificationItem
                          key={notification._id}
                          notification={notification}
                          showToggle={false}
                        />
                      )
                    )}
                  </div>
                ) : (
                  <p className="notification-empty">
                    You’re all caught up.
                  </p>
                )}

                <button
                  className="view-all-notifications"
                  type="button"
                  onClick={openAllNotifications}
                >
                  View all notifications
                </button>
              </section>
            </details>

            <details
              className="account-menu"
              ref={accountMenuRef}
            >
              <summary
                aria-label={`Account menu for ${user.fullName}`}
              >
                <span
                  className="account-avatar"
                  aria-hidden="true"
                >
                  {user.fullName
                    .trim()
                    .charAt(0)
                    .toUpperCase()}
                </span>

                <span className="account-name">
                  {user.fullName}
                </span>

                <span
                  className="account-chevron"
                  aria-hidden="true"
                />
              </summary>

              <div className="account-dropdown">
                <button
                  type="button"
                  onClick={openProfile}
                >
                  Profile
                </button>

                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={isLoggingOut}
                >
                  {isLoggingOut
                    ? 'Logging out…'
                    : 'Log out'}
                </button>
              </div>
            </details>
          </div>
        ) : (
          <div className="topbar-actions">
            <button
              type="button"
              className="theme-switch"
              role="switch"
              aria-checked={theme === 'dark'}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              title={`${theme === 'dark' ? 'Light' : 'Dark'} mode`}
              onClick={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')}
            >
              <span className="theme-switch-track" aria-hidden="true">
                <Sun className="theme-switch-sun" size={13} strokeWidth={2} />
                <span className="theme-switch-thumb" />
                <Moon className="theme-switch-moon" size={13} strokeWidth={2} />
              </span>
            </button>

            <div className="portal-label">
              <span
                className={`service-indicator ${
                  apiAvailable
                    ? 'is-online'
                    : 'is-offline'
                }`}
              />

              <span>{isCheckingSession ? 'Connecting' : apiAvailable ? 'Portal online' : 'Portal offline'}</span>
            </div>
          </div>
        )}
      </header>

      {user && <WorkspaceNav role={user.role} view={currentView} onNavigate={goToWorkspace} onProfile={openProfile} />}

      <main className="portal-view" id="workspace-content" tabIndex={-1} key={currentView}>
      {calendarMessage && (
        <p className="profile-status" role="status">{calendarMessage}</p>
      )}
      {hasStaffWorkspace(user?.role, currentView) ? (
        <StaffWorkspace
          role={user.role}
          view={currentView}
          onNavigate={setCurrentView}
          onSessionExpired={clearSession}
        />
      ) : currentView === 'semester-sandbox' && ['normal_student', 'advising_student', 'advisor', 'coordinator'].includes(user?.role) ? (
        <SemesterSandboxPage role={user.role} onBack={() => setCurrentView('home')} onSessionExpired={clearSession} />
      ) : currentView === 'advisor-priority' && ['advisor', 'coordinator'].includes(user?.role) ? (
        <AdvisorPriorityPage role={user.role} onNavigate={setCurrentView} onBack={() => setCurrentView('home')} onSessionExpired={clearSession} />
      ) : currentView === 'deadlines' && ['normal_student', 'advising_student'].includes(user?.role) ? (
        <DeadlineRescuePage onNavigate={setCurrentView} onBack={() => setCurrentView('home')} onSessionExpired={clearSession} />
      ) :currentView === 'advising-students' && user?.role === 'advisor' ? (
        <AdvisingStudentsPage onBack={() => setCurrentView('home')} onSessionExpired={clearSession} />
      ) : currentView === 'request-extra-hours' && user?.role === 'advisor' ? (
        // Requirement 83: only Advisors request extra hours; Coordinators decide on them (87).
        <ExtraHoursRequestPanel
          onBack={() => setCurrentView('home')}
          onSessionExpired={clearSession}
        />
      ) :currentView === 'student-extra-hours' && user?.role === 'advising_student' ? ( // <-- ADDED
        <StudentExtraHoursPaymentPanel 
          onBack={() => setCurrentView('home')} 
          onSessionExpired={clearSession}
        />
      ) : currentView === 'my-graduation-plans' && user?.role === 'advisor' ? (
        <MyGraduationPlansPage onBack={() => setCurrentView('home')} onSessionExpired={clearSession} />
      ) : currentView === 'graduation-plan' && user?.role === 'advising_student' ? (
        <StudentGraduationPlanPage onBack={() => setCurrentView('home')} onSessionExpired={clearSession} />
      ) : currentView === 'exit-exam-status' && user?.role === 'advising_student' ? (
        <StudentExitExamStatusPage onBack={() => setCurrentView('home')} onSessionExpired={clearSession} />
      ) : currentView === 'schedule' && user ? (
        <StudentSchedulePage
          onBack={() => setCurrentView('home')}
          onSessionExpired={clearSession}
        />
      ) : currentView === 'swap-requests' && user?.role === 'normal_student' ? (
        <SwapRequestsPage activeTab={currentTab} onTabChange={(tab) => setCurrentView(`swap-requests/${tab}`)}
          onBack={() => setCurrentView('home')} onSessionExpired={clearSession} />
      ) : ['slot-changes', 'slot-change-requests'].includes(currentView) && user?.role === 'advising_student' ? (
        <StudentSlotChangePage onBack={() => setCurrentView('home')} onSessionExpired={clearSession} />
      ) : currentView === 'staff-slot-changes' && user?.role === 'advisor' ? (
        <StaffSlotChangePage role={user.role} onBack={() => setCurrentView('home')} onSessionExpired={clearSession} />
      ) : currentView === 'academic-history' && user?.role === 'advising_student' ? (
        <AcademicHistoryView
          endpoint="/api/academic-history/me"
          activeTab={currentTab}
          onTabChange={(tab) => setCurrentView(`academic-history/${tab}`)}
          backLabel="Back to overview"
          onBack={() => setCurrentView('home')}
          onSessionExpired={clearSession}
        />
      ) : currentView === 'scheduling-preferences' && user?.role === 'advising_student' ? (
        <Suspense fallback={<LoadingState label="Loading scheduling preferences" />}>
          <SchedulingPreferencesPage onBack={() => setCurrentView('home')} onSessionExpired={clearSession} />
        </Suspense>
      ) : currentView === 'wallet' && user?.role === 'advising_student' ? (
        <WalletPage
          onBack={() => setCurrentView('home')}
          onSessionExpired={clearSession}
        />
      ) : currentView === 'profile' && user ? (
        <section
          className="profile-page"
          aria-labelledby="profile-title"
        >
          <div className="profile-page-heading">
            <div>
              <h1 id="profile-title">
                My profile
              </h1>
            </div>

            <div className="profile-heading-actions">
              <Button variant="quiet" type="button" disabled={isLoadingProfile} onClick={openProfile}>
                Refresh profile
              </Button>
              <Button
                variant="quiet"
                type="button"
                onClick={() => setCurrentView('home')}
              >
                Back to overview
              </Button>
            </div>
          </div>

          {isLoadingProfile ? (
            <p
              data-loading-placeholder
              className="profile-status"
              role="status"
            >
              Loading profile…
            </p>
          ) : profileError ? (
            <div
              className="profile-error"
              role="alert"
            >
              <p>{profileError}</p>

              <Button
                type="button"
                onClick={openProfile}
              >
                Try again
              </Button>
            </div>
          ) : profile ? (
            <>
              <div className="profile-identity">
                <span
                  className="profile-monogram"
                  aria-hidden="true"
                >
                  {profile.fullName
                    .trim()
                    .charAt(0)
                    .toUpperCase()}
                </span>

                <div>
                  <h2>{profile.fullName}</h2>

                  <div className="profile-email-row">
                    <p>{profile.email}</p>

                    <Button
                      variant="quiet"
                      type="button"
                      onClick={
                        startProfilePasswordChange
                      }
                    >
                      Change password
                    </Button>
                  </div>
                </div>

                <span className="role-label">
                  {roleLabel(profile.role)}
                </span>
              </div>

              {['normal_student', 'advising_student'].includes(profile.role) && <CalendarConnectionPanel />}

              <section
                className="profile-section"
                aria-labelledby="identity-heading"
              >
                <h2 id="identity-heading">
                  Personal information
                </h2>

                <dl className="profile-grid">
                  <div>
                    <dt>Full name</dt>
                    <dd>{profile.fullName}</dd>
                  </div>

                  <div>
                    <dt>GUC email</dt>
                    <dd>{profile.email}</dd>
                  </div>

                  <div>
                    <dt>Role</dt>
                    <dd>
                      {roleLabel(profile.role)}
                    </dd>
                  </div>
                </dl>
              </section>

              {[
                'normal_student',
                'advising_student',
              ].includes(profile.role) && (
                <section
                  className="profile-section"
                  aria-labelledby="student-heading"
                >
                  <h2 id="student-heading">
                    Student information
                  </h2>

                  <dl className="profile-grid student-profile-grid">
                    <div>
                      <dt>Student ID</dt>
                      <dd>
                        {profile.studentId ||
                          'Not provided'}
                      </dd>
                    </div>

                    <div>
                      <dt>Student type</dt>
                      <dd>
                        {profile.studentType ||
                          'Not provided'}
                      </dd>
                    </div>

                    <div>
                      <dt>Major</dt>
                      <dd>
                        <MajorBadge major={profile.major} />
                      </dd>
                    </div>

                    <div>
                      <dt>Current semester</dt>
                      <dd>
                        {profile.currentSemester ||
                          'Not provided'}
                      </dd>
                    </div>

                    <div>
                      <dt>
                        Academic standing
                      </dt>
                      <dd>
                        <StandingBadge standing={profile.academicStanding} fallback="Not provided" />
                      </dd>
                    </div>

                    {profile.role === 'advising_student' && (
                      <>
                        <div>
                          <dt>Advisor name</dt>
                          <dd>{profile.assignedAdvisor?.fullName || 'Not assigned'}</dd>
                        </div>
                        <div>
                          <dt>Advisor GUC email</dt>
                          <dd>
                            {profile.assignedAdvisor?.email
                              ? (
                                <a className="profile-advisor-email" href={`mailto:${profile.assignedAdvisor.email}`}>
                                  {profile.assignedAdvisor.email}
                                </a>
                              )
                              : 'Not applicable'}
                          </dd>
                        </div>
                      </>
                    )}

                    <div>
                      <dt>Schedule status</dt>

                      <dd>
                        <StatusBadge status={profile.scheduleStatus} fallback="Not provided" />
                      </dd>
                    </div>
                  </dl>
                </section>
              )}
            </>
          ) : null}
        </section>
      ) : currentView ===
          'notifications' && user ? (
        <section
          className="notifications-page"
          aria-labelledby="notifications-title"
        >
          <div className="notifications-page-heading">
            <div>
              <h1 id="notifications-title">
                Notifications
              </h1>

              <p>{unreadCount} unread</p>
            </div>

            <Button
              variant="quiet"
              type="button"
              onClick={() =>
                setCurrentView('home')
              }
            >
              Back to overview
            </Button>
          </div>

          {notificationError && (
            <p
              className="notification-error"
              role="alert"
            >
              {notificationError}
            </p>
          )}

          {isLoadingNotifications ? (
            <p
              key="loading"
              data-loading-placeholder
              className="notification-empty"
              role="status"
            >
              Loading notifications…
            </p>
          ) : notifications.length ? (
            <div className="notification-list">
              {notifications.map(
                (notification) => (
                  <NotificationItem
                    key={notification._id}
                    notification={notification}
                    onToggleRead={
                      toggleNotificationRead
                    }
                    updating={
                      updatingNotificationId ===
                      notification._id
                    }
                  />
                )
              )}
            </div>
          ) : (
            <p className="notification-empty">
              You have no notifications yet.
            </p>
          )}
        </section>
      ) : user && authView === 'login' ? (
        <HomeOverview
          user={user}
          onProfile={openProfile}
          onNotifications={openAllNotifications}
          unreadCount={unreadCount}
          onNavigate={setCurrentView}
        />
      ) : (
        <section
          className="login-layout"
          aria-labelledby="page-title"
        >
          <div className="welcome-panel">
            <div className="welcome-intro">
              <p className="institution">German University in Cairo</p>
              <h1 id="page-title">Academic<br /><em>planner.</em></h1>
              <p className="welcome-copy">Your timetable, course preferences and advising record.</p>
            </div>
            <PlannerArtwork />
          </div>

          <section className="login-panel" key={authView}
            aria-labelledby="login-title"
          >
            {isCheckingSession ? (
              <div
                className="session-loading"
                role="status"
              >
                <LoadingState label="Checking your session" />
              </div>
            ) : authView ===
              'request-reset' ? (
              <>

                <h2 id="login-title">
                  Forgot password?
                </h2>

                <p className="form-intro">
                  Enter your GUC email and
                  we’ll send a one-time
                  verification code if the
                  account is active.
                </p>

                <form
                  className="login-form"
                  onSubmit={
                    requestPasswordReset
                  }
                >
                  <label htmlFor="reset-email">
                    GUC email
                  </label>

                  <input
                    id="reset-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    autoCapitalize="none"
                    spellCheck="false"
                    value={resetEmail}
                    onChange={(event) =>
                      setResetEmail(
                        event.target.value
                      )
                    }
                    required
                  />

                  {errorMessage && (
                    <p
                      className="form-error"
                      role="alert"
                    >
                      {errorMessage}
                    </p>
                  )}

                  <Button
                    variant="primary"
                    type="submit"
                    disabled={isSubmitting}
                  >
                    {isSubmitting
                      ? 'Sending code…'
                      : 'Send verification code'}
                  </Button>
                </form>

                <p className="domain-note">
                  In local testing, the code
                  is sent to the configured
                  test inbox.
                </p>

                <Button
                  variant="quiet"
                  type="button"
                  onClick={returnToLogin}
                >
                  {user
                    ? 'Back to profile'
                    : 'Back to sign in'}
                </Button>
              </>
            ) : authView ===
              'confirm-reset' ? (
              <>
                <h2 id="login-title">
                  Choose a new password
                </h2>

                <p className="form-intro">
                  {resetMessage} Check your
                  inbox for the six-digit
                  code.
                </p>

                <form
                  className="login-form"
                  onSubmit={
                    confirmPasswordReset
                  }
                >
                  <label htmlFor="reset-code">
                    One-time code
                  </label>

                  <input
                    id="reset-code"
                    name="one-time-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    value={resetCode}
                    onChange={(event) =>
                      setResetCode(
                        event.target.value.replace(
                          /\D/g,
                          ''
                        )
                      )
                    }
                    required
                  />

                  <label htmlFor="new-password">
                    New password
                  </label>

                  <PasswordInput
                    id="new-password"
                    name="new-password"
                    autoComplete="new-password"
                    minLength={8}
                    value={newPassword}
                    onChange={(event) =>
                      setNewPassword(
                        event.target.value
                      )
                    }
                    required
                  />

                  <label htmlFor="confirm-password">
                    Confirm new password
                  </label>

                  <PasswordInput
                    id="confirm-password"
                    name="confirm-password"
                    autoComplete="new-password"
                    minLength={8}
                    value={confirmPassword}
                    onChange={(event) =>
                      setConfirmPassword(
                        event.target.value
                      )
                    }
                    required
                  />

                  {errorMessage && (
                    <p
                      className="form-error"
                      role="alert"
                    >
                      {errorMessage}
                    </p>
                  )}

                  <Button
                    variant="primary"
                    type="submit"
                    disabled={isSubmitting}
                  >
                    {isSubmitting
                      ? 'Updating password…'
                      : 'Update password'}
                  </Button>
                </form>

                <Button
                  variant="quiet"
                  type="button"
                  onClick={() => {
                    setErrorMessage('');
                    setAuthView(
                      'request-reset'
                    );
                  }}
                >
                  Request a new code
                </Button>
              </>
            ) : authView ===
              'reset-complete' ? (
              <div
                className="reset-complete"
                role="status"
              >

                <h2 id="login-title">
                  You’re all set.
                </h2>

                <p className="form-intro">
                  {resetMessage}
                </p>

                <Button
                  variant="primary"
                  type="button"
                  onClick={returnToLogin}
                >
                  {user
                    ? 'Back to profile'
                    : 'Back to sign in'}
                </Button>
              </div>
            ) : (
              <>

                <h2 id="login-title">
                  Sign in
                </h2>

                <p className="form-intro">
                  Enter your university email and password.
                </p>

                <form
                  className="login-form"
                  onSubmit={handleSubmit}
                >
                  <label htmlFor="email">
                    GUC email
                  </label>

                  <input
                    id="email"
                    name="email"
                    type="email"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck="false"
                    placeholder="name@student.guc.edu.eg"
                    value={email}
                    onChange={(event) =>
                      setEmail(
                        event.target.value
                      )
                    }
                    required
                  />

                  <label htmlFor="password">
                    Password
                  </label>

                  <PasswordInput
                    id="password"
                    name="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) =>
                      setPassword(
                        event.target.value
                      )
                    }
                    required
                  />

                  {errorMessage && (
                    <p
                      className="form-error"
                      role="alert"
                    >
                      {errorMessage}
                    </p>
                  )}

                  <Button
                    variant="primary"
                    type="submit"
                    className={loginSuccess ? 'login-submit-success' : ''}
                    disabled={isSubmitting}
                  >
                    {loginSuccess
                      ? 'Signed in'
                      : isSubmitting
                      ? 'Signing in…'
                      : 'Sign in'}
                    {loginSuccess
                      ? <Check size={18} aria-hidden="true" />
                      : <ArrowRight size={18} aria-hidden="true" />}
                  </Button>
                </form>

                <Button
                  variant="quiet" className="forgot-password"
                  type="button"
                  onClick={() => {
                    setResetEmail(email);
                    setErrorMessage('');
                    setAuthView(
                      'request-reset'
                    );
                  }}
                >
                  Forgot password?
                </Button>

                <p className="domain-note">
                  Student email ends in @student.guc.edu.eg. Staff use @guc.edu.eg.
                </p>
              </>
            )}
          </section>
        </section>
      )}

      </main>

      <footer className="footer">
        <span>German University in Cairo</span>
        <span>Student &amp; Advising Services</span>
      </footer>
    </div>
  );
}
