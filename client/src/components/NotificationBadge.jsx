import { useEffect, useRef, useState } from 'react';

const label = (count) => (count > 99 ? '99+' : String(count));

// Unread-notification count on the bell. It springs in when the first notification arrives,
// rolls the digits up or down when the count changes and shrinks away at zero, instead of
// mounting and unmounting abruptly. Animations live in motion.css (off for reduced motion).
export default function NotificationBadge({ count }) {
  const [shown, setShown] = useState(count > 0 ? count : 0);
  const [previous, setPrevious] = useState(null);
  const [leaving, setLeaving] = useState(false);
  const lastCount = useRef(count);

  useEffect(() => {
    const before = lastCount.current;
    lastCount.current = count;
    if (count === before) return undefined;
    if (count > 0) {
      setLeaving(false);
      setPrevious(before > 0 && label(before) !== label(count)
        ? { value: before, direction: count > before ? 'up' : 'down' } : null);
      setShown(count);
      const timer = window.setTimeout(() => setPrevious(null), 260);
      return () => window.clearTimeout(timer);
    }
    setLeaving(true);
    const timer = window.setTimeout(() => { setShown(0); setLeaving(false); setPrevious(null); }, 200);
    return () => window.clearTimeout(timer);
  }, [count]);

  if (!shown) return null;
  return (
    <span className={`notification-count${leaving ? ' is-leaving' : ''}`} aria-hidden="true">
      {previous && (
        <span key={`out-${previous.value}`} className={`count-value is-out roll-${previous.direction}`}>
          {label(previous.value)}
        </span>
      )}
      <span key={`in-${shown}`} className={`count-value${previous ? ` is-in roll-${previous.direction}` : ''}`}>
        {label(shown)}
      </span>
    </span>
  );
}
