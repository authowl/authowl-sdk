import * as React from 'react';

/** The path, not the target: the document sees a press in a shadow root as one on its host. */
function holds(root: HTMLElement | null, event: Event): boolean {
  if (!root) return false;
  const path = event.composedPath();
  if (path.includes(root)) return true;
  // A closed shadow root hides the rest of the path. What happened in it is unknown, so the menu stays.
  for (let node = root.getRootNode(); node instanceof ShadowRoot; node = node.host.getRootNode()) {
    if (path[0] === node.host) return true;
  }
  return false;
}

/**
 * Closes an open menu on Escape, and when the reader presses or moves the focus outside `rootRef`. Spread the returned
 * handler on that root: Escape inside it closes the menu alone, and not a dialog of the host's around it.
 */
export function useDismiss(
  open: boolean,
  rootRef: React.RefObject<HTMLElement | null>,
  onDismiss: (reason: 'escape' | 'outside') => void,
): { onKeyDown: (event: React.KeyboardEvent) => void } {
  const dismiss = React.useRef(onDismiss);
  dismiss.current = onDismiss;
  React.useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (!holds(rootRef.current, event)) dismiss.current('outside');
    };
    // For a browser that leaves the focus on the page after a press on the trigger, as Safari does.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      dismiss.current('escape');
    };
    // On the way down, so that a part of the page that keeps its events to itself still closes the menu.
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
      document.removeEventListener('keydown', escape);
    };
  }, [open, rootRef]);
  return {
    onKeyDown: (event) => {
      if (!open || event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      dismiss.current('escape');
    },
  };
}
