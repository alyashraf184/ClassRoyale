import { useCallback, useState } from 'react';
import { flushSync } from 'react-dom';

let pending = [];
let scheduled = false;
let activeTransition;

// Batch related navigation changes into one snapshot, including updates from effects.
function scheduleNavigation(update) {
  pending.push(update);
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => {
    scheduled = false;
    const updates = pending;
    pending = [];
    const apply = () => updates.forEach((operation) => operation());
    activeTransition?.skipTransition();
    if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      apply();
      return;
    }
    let applied = false;
    const commit = () => {
      if (applied) return;
      applied = true;
      flushSync(apply);
    };
    try {
      const transition = document.startViewTransition(commit);
      activeTransition = transition;
      // Snapshot failures must never block navigation.
      transition.ready.catch(() => {});
      transition.finished.catch(() => {}).finally(() => {
        if (activeTransition === transition) activeTransition = undefined;
      });
    } catch {
      commit();
    }
  });
}

export default function useNavigationState(initialValue) {
  const [value, setValue] = useState(initialValue);
  const navigate = useCallback((nextValue) => {
    scheduleNavigation(() => setValue(nextValue));
  }, []);
  return [value, navigate];
}
