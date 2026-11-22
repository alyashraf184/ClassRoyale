import { useEffect } from 'react';

const placeholder = '.loading-state, .page-loading-state, [data-loading-placeholder]';
const excluded = `${placeholder}, .study-background, .wordmark, .workspace-nav, [hidden], [contenteditable]:not([contenteditable='false']), select, textarea, script, style`;

function addVisibleChange(targets, node) {
  if (node instanceof HTMLElement && !(node instanceof HTMLImageElement)) {
    targets.add(node);
  } else if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) {
    if (node.parentElement) targets.add(node.parentElement);
  }
}

export default function useLoadingReveal(shellRef) {
  useEffect(() => {
    const shell = shellRef.current;
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const activeReveals = new WeakMap();

    function canReveal(element) {
      return element.isConnected && (shell.contains(element) || element.closest('.ui-dropdown-menu'))
        && !element.matches('.portal-view') && !element.closest(excluded);
    }

    function reveal(element) {
      if (activeReveals.get(element)?.playState === 'running') return;
      const animation = element.animate?.([{ opacity: 0 }, {}], { duration: 450, easing: 'ease-out' });
      if (animation) activeReveals.set(element, animation);
    }

    function handleImageLoad(event) {
      if (!motionPreference.matches && event.target instanceof HTMLImageElement && canReveal(event.target)) {
        reveal(event.target);
      }
    }

    const observer = new MutationObserver((changes) => {
      if (motionPreference.matches) return;

      // Results can arrive without a spinner and can update an existing node.
      // Reveal the changed parts of each render, including portalled options.
      const changesToReveal = new Set();
      for (const { type, target, addedNodes, oldValue } of changes) {
        if (type === 'attributes') {
          if (!target.hidden) addVisibleChange(changesToReveal, target);
        } else if (type === 'characterData') {
          if (target.data !== oldValue) addVisibleChange(changesToReveal, target);
        } else {
          for (const node of addedNodes) addVisibleChange(changesToReveal, node);
        }
      }

      const candidates = new Set([...changesToReveal].filter(canReveal));
      const roots = [...candidates].filter((element) => {
        // One fade for an inserted block, even if React also changed its children.
        for (let parent = element.parentElement; parent; parent = parent.parentElement) {
          if (candidates.has(parent)) return false;
        }
        return element.checkVisibility?.({ visibilityProperty: true }) ?? true;
      });
      roots.forEach(reveal);
    });

    observer.observe(document.body, {
      childList: true, subtree: true, characterData: true, characterDataOldValue: true,
      attributeFilter: ['hidden'],
    });
    shell.addEventListener('load', handleImageLoad, true);
    return () => {
      observer.disconnect();
      shell.removeEventListener('load', handleImageLoad, true);
    };
  }, [shellRef]);
}
