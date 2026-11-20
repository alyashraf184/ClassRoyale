import { useCallback, useState } from 'react';
import { flushSync } from 'react-dom';

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let queue = [];
let active;

function enterContent() {
  const content = document.getElementById('workspace-content');
  content?.animate?.([{ opacity: .65, translate: '0 4px' }, { opacity: 1, translate: '0 0' }],
    { duration: 180, easing: 'ease-out' });
}

// A screen change can update several related pieces of state in one event.
export function transitionNavigation(update) {
  queue.push(update);
  if (queue.length > 1) return;
  queueMicrotask(() => {
    const updates = queue;
    queue = [];
    // Apply a superseded snapshot's update before this one, even on rapid Back/Forward.
    if (active) {
      active.transition.skipTransition();
      active.commit();
      active = undefined;
    }

    let applied = false;
    function commit() {
      if (applied) return;
      applied = true;
      flushSync(() => updates.forEach((operation) => operation()));
    }

    if (reduceMotion() || document.hidden) {
      commit();
      return;
    }
    if (document.startViewTransition) {
      try {
        const transition = document.startViewTransition(commit);
        active = { transition, commit };
        transition.ready.catch(() => {});
        transition.finished.finally(() => {
          if (active?.transition === transition) active = undefined;
        }).catch(() => {});
        return;
      } catch {
        // Fall through to a content entrance when the browser cannot take a snapshot.
      }
    }
    commit();
    enterContent();
  });
}

export function animatePress(event) {
  const control = event.target.closest?.('button, summary, a[href], [role="option"]');
  if (!control || control.matches(':disabled, [aria-disabled="true"]') || reduceMotion()) return;
  control.animate?.([{ translate: '0 1px', opacity: .79 }, { translate: '0 0', opacity: 1 }],
    { duration: 160, easing: 'ease-out' });
}

export default function useNavigationState(initialValue) {
  const [value, setValue] = useState(initialValue);
  const navigate = useCallback((next) => transitionNavigation(() => setValue(next)), []);
  return [value, navigate];
}
