import StudentExtraHoursPaymentPanel from './advising/StudentExtraHoursPaymentPanel.jsx';
import ExtraHoursApprovalsPage from './admin/ExtraHoursApprovalsPage.jsx';
import useNavigationState from './hooks/useNavigationState.js';
import ExtraHoursRequestPanel from './advising/ExtraHoursRequestPanel.jsx';
import { useEffect, useRef, useState } from 'react';
import { Bell, BookOpen, CalendarDays, ClipboardList, CreditCard, FileClock, GraduationCap, History, LayoutDashboard, Settings, Users } from 'lucide-react';
import MyGraduationPlansPage from './academic/MyGraduationPlansPage.jsx';
import StudentGraduationPlanPage from './academic/StudentGraduationPlanPage.jsx';
import StudentExitExamStatusPage from './academic/StudentExitExamStatusPage.jsx';
import AdminArea from './admin/AdminArea.jsx';
import AdvisingStudentsPage from './advising/AdvisingStudentsPage.jsx';
import StudentSchedulePage from './StudentSchedulePage.jsx';
import SwapDestinationsPage from './SwapDestinationsPage.jsx';
import SwapRequestsPage from './swaps/SwapRequestsPage.jsx';
import StudentSlotChangePage from './slotchange/StudentSlotChangePage.jsx';
import StaffSlotChangePage from './slotchange/StaffSlotChangePage.jsx';
import AcademicHistoryView from './academic/AcademicHistoryView.jsx';
import SchedulingPreferencesPage from './preferences/SchedulingPreferencesPage.jsx';
import WalletPage from './wallet/WalletPage.jsx';
import PasswordInput from './components/PasswordInput.jsx';
import CalendarConnectionPanel from './CalendarConnectionPanel.jsx';
import LoadingState from './components/LoadingState.jsx';
import AnimatedBackground from './components/AnimatedBackground.jsx';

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

function signedInView(user) {
  return ['administrator', 'coordinator'].includes(user.role) ? 'admin' : 'home';
}

function navigationGroups(user) {
  if (user.role === 'normal_student') {
    return [{
      label: 'My workspace',
      items: [
        ['home', 'Overview', LayoutDashboard],
        ['schedule', 'My schedule', CalendarDays],
        ['swap-destinations', 'Swap groups', Users],
      ],
    }];
  }
  if (user.role === 'advising_student') {
    return [{
      label: 'My workspace',
      items: [
        ['home', 'Overview', LayoutDashboard],
        ['schedule', 'My schedule', CalendarDays],
        ['scheduling-preferences', 'Scheduling preferences', ClipboardList],
        ['slot-change-requests', 'Slot-change requests', FileClock],
        ['academic-history', 'Academic history', History],
        ['graduation-plan', 'Graduation plan', GraduationCap],
        ['exit-exam-status', 'Exit-exam requests', FileClock],
        ['wallet', 'My wallet', CreditCard],
        ['student-extra-hours', 'Extra Hours Payment', CreditCard], // <-- ADDED
      ],
    }];
  }
  if (user.role === 'advisor') {
    return [{
      label: 'Advising',
      items: [
        ['home', 'Overview', LayoutDashboard],
        ['advising-students', 'Student directory', Users],
        ['request-extra-hours', 'Extra hours request', FileClock],
        ['my-graduation-plans', 'My graduation plans', GraduationCap],
      ],
    }];
  }
  return [{
    label: 'Workspace',
    items: [
      ['home', 'Overview', LayoutDashboard],
      ['admin', user.role === 'coordinator' ? 'Operations' : 'Administration', Settings],
      ...(user.role === 'coordinator' ? [['request-extra-hours', 'Extra hours request', FileClock]] : []),
      ['extra-hours-approvals', 'Extra Hours Approvals', FileClock],
    ],
  }];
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
        <label className="notification-read-toggle">
          <span>{notification.isRead ? 'Read' : 'Unread'}</span>

          <input
            type="checkbox"
            role="switch"
            checked={notification.isRead}
            disabled={updating}
            aria-label={`${
              notification.isRead ? 'Mark as unread' : 'Mark as read'
            }: ${notification.title}`}
            onChange={(event) =>
              onToggleRead(notification._id, event.target.checked)
            }
          />

          <span
            className="notification-switch-track"
            aria-hidden="true"
          />
        </label>
      )}
    </article>
  );
}

function HomeOverview({ user, profile, unreadCount, onNavigate }) {
  const details = profile || user;
  const isStudent = ['normal_student', 'advising_student'].includes(user.role);
  const isAdvisingStudent = user.role === 'advising_student';
  const isStaff = ['advisor', 'administrator', 'coordinator'].includes(user.role);
  const cards = isStudent
    ? [
        ['schedule', CalendarDays, 'View your schedule', 'See this week’s classes, rooms, and course groups.'],
        ...(isAdvisingStudent ? [['scheduling-preferences', ClipboardList, 'Review preferences', 'Update your course priorities before the next scheduling cycle.']] : [['swap-destinations', Users, 'Explore swap groups', 'Find available groups and track swap requests.']]),
        [isAdvisingStudent ? 'academic-history' : 'profile', isAdvisingStudent ? History : BookOpen, isAdvisingStudent ? 'Review academic history' : 'View your profile', isAdvisingStudent ? 'Check your completed, current, and remaining courses.' : 'Review your account and student information.'],
      ]
    : isStaff
      ? [
          [user.role === 'advisor' ? 'advising-students' : 'admin', user.role === 'advisor' ? Users : LayoutDashboard, user.role === 'advisor' ? 'Open student directory' : 'Open operations', user.role === 'advisor' ? 'Review assigned students and their workflow progress.' : 'See pending work and manage portal operations.'],
          ['profile', BookOpen, 'Review your profile', 'Keep your account and contact details up to date.'],
          [user.role === 'advisor' ? 'profile' : 'admin', user.role === 'advisor' ? BookOpen : Settings, user.role === 'advisor' ? 'Account details' : 'Manage portal setup', user.role === 'advisor' ? 'Review your role and account information.' : 'Manage terms, courses, and operational configuration.'],
        ]
      : [];

  return (
    <section className="home-overview" aria-labelledby="home-overview-title">
      <div className="home-overview-hero">
        <div>
          <p className="eyebrow">YOUR WORKSPACE</p>
          <h1 id="home-overview-title">Good to see you, {details.fullName?.split(' ')[0] || 'there'}.</h1>
          <p>Everything you need for your university schedule, in one place.</p>
        </div>
        <div className="home-overview-date">
          <span>{new Intl.DateTimeFormat(undefined, { weekday: 'long' }).format(new Date())}</span>
          <strong>{new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric' }).format(new Date())}</strong>
        </div>
      </div>

      <div className="home-overview-heading">
        <div><p className="eyebrow">QUICK ACCESS</p><h2>What would you like to do?</h2></div>
      </div>
      <div className="home-overview-actions">
        {cards.map(([view, Icon, title, copy]) => (
          <button type="button" className="home-action-card" key={view} onClick={() => onNavigate(view)}>
            <span className="home-action-icon"><Icon size={20} strokeWidth={1.8} aria-hidden="true" /></span>
            <span><strong>{title}</strong><small>{copy}</small></span>
            <span className="home-action-arrow" aria-hidden="true">→</span>
          </button>
        ))}
      </div>

      <div className="home-overview-footer">
        <span className="home-overview-footer-mark" aria-hidden="true">CR</span>
        <p>ClassRoyale keeps your schedule, requests, and progress connected.</p>
      </div>
    </section>
  );
}

export default function App() {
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

  const [currentView, setCurrentView] = useNavigationState('home');

  const [errorMessage, setErrorMessage] = useState('');
  const [profileError, setProfileError] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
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

  const accountMenuRef = useRef(null);
  const notificationMenuRef = useRef(null);

  useEffect(() => {
    if (!user) return undefined;
    const viewFromLocation = () => {
      const view = window.location.hash.replace(/^#\/?/, '');
      if (view) setCurrentView(view);
    };
    viewFromLocation();
    window.addEventListener('popstate', viewFromLocation);
    return () => window.removeEventListener('popstate', viewFromLocation);
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const currentPath = window.location.hash.replace(/^#\/?/, '');
    if (currentPath === currentView) return;
    window.history.pushState({}, '', `#/${currentView}`);
  }, [currentView, user]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const calendar = params.get('calendar');
    if (calendar === 'connected') {
      setCalendarMessage('Google Calendar connected and synchronized.');
      window.history.replaceState({}, '', window.location.pathname);
    } else if (calendar === 'error') {
      setCalendarMessage(`Google Calendar connection failed: ${params.get('message') || 'Unknown error.'}`);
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
        setUser(null);
        setCurrentView('home');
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
    } catch {
      setNotificationError(
        'Notifications could not be loaded. Please try again.'
      );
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
        setUser(null);
        setCurrentView('home');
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
    } catch {
      setNotificationError(
        'The read status could not be updated. Please try again.'
      );
    } finally {
      setUpdatingNotificationId(null);
    }
  }

  function openAllNotifications() {
    if (notificationMenuRef.current) {
      notificationMenuRef.current.open = false;
    }

    setCurrentView('notifications');

    void loadNotifications();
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

        setUser(result.user);
        setCurrentView(signedInView(result.user));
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

      setUser(result.user);
      setCurrentView(signedInView(result.user));
      setPassword('');
      setApiAvailable(true);
    } catch {
      setApiAvailable(false);

      setErrorMessage(
        'The sign-in service is unavailable. Please try again shortly.'
      );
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

      setUser(null);
      setProfile(null);

      setNotifications([]);
      setRecentNotifications([]);

      setUnreadCount(0);

      setCurrentView('home');

      setEmail('');
      setPassword('');
    } catch {
      setErrorMessage(
        'Unable to log out. Please try again.'
      );
    } finally {
      setIsLoggingOut(false);
    }
  }

  async function openProfile() {
    if (accountMenuRef.current) {
      accountMenuRef.current.open = false;
    }

    setCurrentView('profile');

    setProfile(null);
    setProfileError('');

    setIsLoadingProfile(true);

    try {
      const response = await fetch('/api/profile/me', {
        credentials: 'include',
      });

      const result = await response.json();

      if (response.status === 401) {
        setUser(null);
        setCurrentView('home');
        return;
      }

      if (!response.ok) {
        throw new Error(
          result.error ?? 'Unable to load your profile.'
        );
      }

      setProfile(result.profile);
    } catch {
      setProfileError(
        'Your profile could not be loaded. Please try again.'
      );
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
    } catch {
      setApiAvailable(false);

      setErrorMessage(
        'The sign-in service is unavailable. Please try again shortly.'
      );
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
    } catch {
      setApiAvailable(false);

      setErrorMessage(
        'The sign-in service is unavailable. Please try again shortly.'
      );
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

    setCurrentView(
      user && profile ? 'profile' : 'home'
    );
  }

  return (
    <>
    <AnimatedBackground subdued={Boolean(user)} />
    <main className={`page-shell ${user ? 'page-shell-authenticated' : ''}`}>
      <header className="topbar">
        <a
          className="wordmark"
          href="/"
          aria-label="ClassRoyale home"
        >
          <img src="/classroyale-logo.png" alt="ClassRoyale" />
        </a>

        {user ? (
          <div className="topbar-actions">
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

                {unreadCount > 0 && (
                  <span
                    className="notification-count"
                    aria-hidden="true"
                  >
                    {unreadCount > 99
                      ? '99+'
                      : unreadCount}
                  </span>
                )}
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

                {[
                  'normal_student',
                  'advising_student',
                ].includes(user.role) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (accountMenuRef.current) {
                        accountMenuRef.current.open = false;
                      }
                      setCurrentView('schedule');
                    }}
                  >
                    My schedule
                  </button>
                )}

                {user.role === 'normal_student' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (accountMenuRef.current) {
                        accountMenuRef.current.open = false;
                      }
                      setCurrentView('swap-destinations');
                    }}
                  >
                    Swap destination groups
                  </button>
                )}

                {user.role === 'advising_student' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (accountMenuRef.current) {
                        accountMenuRef.current.open = false;
                      }
                      setCurrentView('academic-history');
                    }}
                  >
                    Academic history
                  </button>
                )}

                {user.role === 'advising_student' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (accountMenuRef.current) {
                        accountMenuRef.current.open = false;
                      }
                      setCurrentView('scheduling-preferences');
                    }}
                  >
                    Scheduling preferences
                  </button>
                )}

                {user.role === 'advising_student' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (accountMenuRef.current) {
                        accountMenuRef.current.open = false;
                      }
                      setCurrentView('wallet');
                    }}
                  >
                    My wallet
                  </button>
                )}

                {user.role === 'normal_student' && (
                  <button type="button" onClick={() => {
                    if (accountMenuRef.current) accountMenuRef.current.open = false;
                    setCurrentView('swap-requests');
                  }}>Schedule swaps</button>
                )}

                {user.role === 'advising_student' && (
                  <button type="button" onClick={() => {
                    if (accountMenuRef.current) accountMenuRef.current.open = false;
                    setCurrentView('slot-changes');
                  }}>Slot-change requests</button>
                )}

                {['advisor', 'coordinator'].includes(user.role) && (
                  <button type="button" onClick={() => {
                    if (accountMenuRef.current) accountMenuRef.current.open = false;
                    setCurrentView('staff-slot-changes');
                  }}>Slot-change requests</button>
                )}

                {user.role === 'advisor' && (
                  <button type="button" onClick={() => {
                    if (accountMenuRef.current) accountMenuRef.current.open = false;
                    setCurrentView('advising-students');
                  }}>Advising students</button>
                )}

                {[
                  'administrator',
                  'coordinator',
                ].includes(user.role) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (accountMenuRef.current) {
                        accountMenuRef.current.open =
                          false;
                      }

                      setCurrentView('admin');
                    }}
                  >
                    Administration
                  </button>
                )}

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
          <div className="portal-label">
            <span
              className={`service-indicator ${
                apiAvailable
                  ? 'is-online'
                  : 'is-offline'
              }`}
            />

            <span>GUC UNIVERSITY SCHEDULE</span>
          </div>
        )}
      </header>

      {user && (
        <aside className="portal-sidebar" aria-label="Primary navigation">
          <div className="portal-sidebar-heading">
            <span className="portal-sidebar-kicker">WORKSPACE</span>
            <span className="portal-sidebar-role">{roleLabel(user.role)}</span>
          </div>
          <nav>
            {navigationGroups(user).map((group) => (
              <div className="portal-nav-group" key={group.label}>
                <p>{group.label}</p>
                {group.items.map(([view, label, Icon]) => (
                  <button
                    className={currentView === view ? 'is-active' : ''}
                    type="button"
                    key={view}
                    aria-current={currentView === view ? 'page' : undefined}
                    onClick={() => setCurrentView(view)}
                  >
                    <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            ))}
          </nav>
          <div className="portal-sidebar-footer">
            <button type="button" onClick={openProfile}>
              <BookOpen size={17} strokeWidth={1.8} aria-hidden="true" />
              <span>Profile</span>
            </button>
          </div>
        </aside>
      )}

      <div className={`portal-view ${currentView === 'home' ? 'portal-view-home' : ''}`} key={currentView}>
      {calendarMessage && (
        <p className="profile-status" role="status">{calendarMessage}</p>
      )}
      {currentView === 'admin' &&
      ['administrator', 'coordinator'].includes(
        user?.role
      ) ? (
        <AdminArea
          userRole={user.role}
          onExit={() => setCurrentView('home')}
          onSessionExpired={() => {
            setUser(null);
            setCurrentView('home');
          }}
        />
      ) : currentView === 'advising-students' && user?.role === 'advisor' ? (
        <AdvisingStudentsPage onBack={() => setCurrentView('home')} onSessionExpired={() => {
          setUser(null);
          setCurrentView('home');
        }} />
      ) : currentView === 'request-extra-hours' && ['advisor', 'coordinator'].includes(user?.role) ? (
        <ExtraHoursRequestPanel 
          onBack={() => setCurrentView('home')} 
          onSessionExpired={() => {
            setUser(null);
            setCurrentView('home');
          }} 
        />
      ) : currentView === 'extra-hours-approvals' && user?.role === 'coordinator' ? (
        <ExtraHoursApprovalsPage 
          onBack={() => setCurrentView('admin')} 
          onSessionExpired={() => {
            setUser(null);
            setCurrentView('home');
          }} 
        />
      ) : currentView === 'student-extra-hours' && user?.role === 'advising_student' ? ( // <-- ADDED
        <StudentExtraHoursPaymentPanel 
          onBack={() => setCurrentView('home')} 
          onSessionExpired={() => {
            setUser(null);
            setCurrentView('home');
          }} 
        />
      ) : currentView === 'my-graduation-plans' && user?.role === 'advisor' ? (
        <MyGraduationPlansPage onBack={() => setCurrentView('home')} onSessionExpired={() => {
          setUser(null);
          setCurrentView('home');
        }} />
      ) : currentView === 'graduation-plan' && user?.role === 'advising_student' ? (
        <StudentGraduationPlanPage onBack={() => setCurrentView('home')} onSessionExpired={() => {
          setUser(null);
          setCurrentView('home');
        }} />
      ) : currentView === 'exit-exam-status' && user?.role === 'advising_student' ? (
        <StudentExitExamStatusPage onBack={() => setCurrentView('home')} onSessionExpired={() => {
          setUser(null);
          setCurrentView('home');
        }} />
      ) : currentView === 'schedule' && user ? (
        <StudentSchedulePage
          onBack={() => setCurrentView('home')}
          onSessionExpired={() => {
            setUser(null);
            setCurrentView('home');
          }}
        />
      ) : currentView === 'swap-destinations' && user?.role === 'normal_student' ? (
        <SwapDestinationsPage
          onBack={() => setCurrentView('home')}
          onSessionExpired={() => {
            setUser(null);
            setCurrentView('home');
          }}
        />
      ) : currentView === 'swap-requests' && user?.role === 'normal_student' ? (
        <SwapRequestsPage onBack={() => setCurrentView('home')} onSessionExpired={() => {
            setUser(null);
            setCurrentView('home');
          }} />
      ) : currentView === 'slot-changes' && user?.role === 'advising_student' ? (
        <StudentSlotChangePage onBack={() => setCurrentView('home')} onSessionExpired={() => {
            setUser(null);
            setCurrentView('home');
          }} />
      ) : currentView === 'staff-slot-changes' && ['advisor', 'coordinator'].includes(user?.role) ? (
        <StaffSlotChangePage role={user.role} onBack={() => setCurrentView(user.role === 'coordinator' ? 'admin' : 'home')} onSessionExpired={() => {
            setUser(null);
            setCurrentView('home');
          }} />
      ) : currentView === 'academic-history' && user?.role === 'advising_student' ? (
        <AcademicHistoryView
          endpoint="/api/academic-history/me"
          backLabel="Back to overview"
          onBack={() => setCurrentView('home')}
          onSessionExpired={() => {
            setUser(null);
            setCurrentView('home');
          }}
        />
      ) : currentView === 'scheduling-preferences' && user?.role === 'advising_student' ? (
        <SchedulingPreferencesPage
          onBack={() => setCurrentView('home')}
          onSessionExpired={() => {
            setUser(null);
            setCurrentView('home');
          }}
        />
      ) : currentView === 'wallet' && user?.role === 'advising_student' ? (
        <WalletPage
          onBack={() => setCurrentView('home')}
          onSessionExpired={() => {
            setUser(null);
            setCurrentView('home');
          }}
        />
      ) : currentView === 'profile' && user ? (
        <section
          className="profile-page"
          aria-labelledby="profile-title"
        >
          <div className="profile-page-heading">
            <div>
              <p className="eyebrow">
                ACCOUNT DETAILS
              </p>

              <h1 id="profile-title">
                My profile
              </h1>
            </div>

            <div className="profile-heading-actions">
              <button className="text-button" type="button" disabled={isLoadingProfile} onClick={openProfile}>
                Refresh profile
              </button>
              <button
                className="text-button"
                type="button"
                onClick={() => setCurrentView('home')}
              >
                Back to overview
              </button>
            </div>
          </div>

          {isLoadingProfile ? (
            <p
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

              <button
                className="text-button"
                type="button"
                onClick={openProfile}
              >
                Try again
              </button>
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

                    <button
                      className="profile-email-action"
                      type="button"
                      onClick={
                        startProfilePasswordChange
                      }
                    >
                      Change password
                    </button>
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
                        {profile.major ||
                          'Not provided'}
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
                        {profile.academicStanding ||
                          'Not provided'}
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
                        {profile.scheduleStatus ||
                          'Not provided'}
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
              <p className="eyebrow">
                YOUR UPDATES
              </p>

              <h1 id="notifications-title">
                Notifications
              </h1>

              <p>{unreadCount} unread</p>
            </div>

            <button
              className="text-button"
              type="button"
              onClick={() =>
                setCurrentView('home')
              }
            >
              Back to overview
            </button>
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
          profile={profile}
          unreadCount={unreadCount}
          onNavigate={setCurrentView}
        />
      ) : (
        <section
          className="login-layout"
          aria-labelledby="page-title"
        >
          <div className="welcome-panel">
            <img className="welcome-logo" src="/classroyale-logo.png" alt="ClassRoyale" />
            <p className="eyebrow">
              ADVISING PORTAL · GUC
            </p>

            <h1 id="page-title">
              Your university
              <br />
              schedule.
            </h1>

            <p className="welcome-copy">
              View your timetable, manage course preferences,
              and follow your advising progress.
            </p>

            <div
              className="welcome-rule"
              aria-hidden="true"
            >
              <span>PLAN</span>
              <span>·</span>
              <span>ADVISE</span>
              <span>·</span>
              <span>PROGRESS</span>
            </div>
          </div>

          <section
            className="login-panel"
            aria-labelledby="login-title"
          >
            {isCheckingSession ? (
              <div
                className="session-loading"
                role="status"
              >
                <LoadingState label="Checking your session" />
              </div>
            ) : user &&
              authView === 'login' ? (
              <div
                className="signed-in-state"
                role="status"
              >
                <p className="section-label">
                  SIGNED IN
                </p>

                <h2 id="login-title">
                  Welcome, {user.fullName}.
                </h2>

                <p className="signed-in-email">
                  {user.email}
                </p>

                <span className="role-label">
                  {roleLabel(user.role)}
                </span>

                {errorMessage && (
                  <p
                    className="form-error"
                    role="alert"
                  >
                    {errorMessage}
                  </p>
                )}
              </div>
            ) : authView ===
              'request-reset' ? (
              <>
                <p className="section-label">
                  ACCOUNT RECOVERY
                </p>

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

                  <button
                    className="submit-button"
                    type="submit"
                    disabled={isSubmitting}
                  >
                    {isSubmitting
                      ? 'Sending code…'
                      : 'Send verification code'}
                  </button>
                </form>

                <p className="domain-note">
                  In local testing, the code
                  is sent to the configured
                  test inbox.
                </p>

                <button
                  className="text-button"
                  type="button"
                  onClick={returnToLogin}
                >
                  {user
                    ? 'Back to profile'
                    : 'Back to sign in'}
                </button>
              </>
            ) : authView ===
              'confirm-reset' ? (
              <>
                <p className="section-label">
                  VERIFY YOUR EMAIL
                </p>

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

                  <button
                    className="submit-button"
                    type="submit"
                    disabled={isSubmitting}
                  >
                    {isSubmitting
                      ? 'Updating password…'
                      : 'Update password'}
                  </button>
                </form>

                <button
                  className="text-button"
                  type="button"
                  onClick={() => {
                    setErrorMessage('');
                    setAuthView(
                      'request-reset'
                    );
                  }}
                >
                  Request a new code
                </button>
              </>
            ) : authView ===
              'reset-complete' ? (
              <div
                className="reset-complete"
                role="status"
              >
                <p className="section-label">
                  PASSWORD UPDATED
                </p>

                <h2 id="login-title">
                  You’re all set.
                </h2>

                <p className="form-intro">
                  {resetMessage}
                </p>

                <button
                  className="submit-button"
                  type="button"
                  onClick={returnToLogin}
                >
                  {user
                    ? 'Back to profile'
                    : 'Back to sign in'}
                </button>
              </div>
            ) : (
              <>
                <p className="section-label">
                  ACCOUNT ACCESS
                </p>

                <h2 id="login-title">
                  Sign in
                </h2>

                <p className="form-intro">
                  Use the GUC email and
                  password associated with
                  your account.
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

                  <button
                    className="submit-button"
                    type="submit"
                    disabled={isSubmitting}
                  >
                    {isSubmitting
                      ? 'Signing in…'
                      : 'Sign in'}
                  </button>
                </form>

                <button
                  className="text-button forgot-password"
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
                </button>

                <p className="domain-note">
                  Students use
                  {' '}
                  @student.guc.edu.eg · Staff use
                  {' '}
                  @guc.edu.eg
                </p>
              </>
            )}
          </section>
        </section>
      )}

      </div>

      <footer className="footer">
        <span>
          GERMAN UNIVERSITY IN CAIRO
        </span>

        <span>
          STUDENT &amp; ADVISING SERVICES
        </span>
      </footer>
    </main>
    </>
  );
}