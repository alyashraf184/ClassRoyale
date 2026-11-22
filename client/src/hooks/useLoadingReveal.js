import { useEffect } from 'react';

const placeholder = '.loading-state, .page-loading-state, [data-loading-placeholder]';

function containsPlaceholder(node) {
  return node instanceof Element && (node.matches(placeholder) || node.querySelector(placeholder));
}

export default function useLoadingReveal(shellRef) {
  useEffect(() => {
    const shell = shellRef.current;
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');

    const observer = new MutationObserver((changes) => {
      if (motionPreference.matches) return;

      // React removes the placeholder and inserts the result in the same commit.
      // Pair those changes by parent so the surrounding controls stay steady.
      const resolvedParents = new Set();
      for (const { target, removedNodes } of changes) {
        if (target !== shell && target.isConnected && Array.from(removedNodes).some(containsPlaceholder)) {
          resolvedParents.add(target);
        }
      }
      if (!resolvedParents.size) return;

      for (const { target, addedNodes } of changes) {
        if (!resolvedParents.has(target)) continue;
        for (const node of addedNodes) {
          if (node instanceof Element && node.isConnected && !node.matches(placeholder)) {
            node.animate?.([{ opacity: 0 }, {}], { duration: 450, easing: 'ease-out' });
          }
        }
      }
    });

    observer.observe(shell, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [shellRef]);
}
