'use client';
import { useSlot } from '../elements';
import * as React from 'react';
import { useT } from '../i18n';
import { FormError } from './FormError';
import { safeRedirect } from './redirect';
import { Busy } from './Spinner';
import { useSignOutAction } from './use-sign-out-action';

export type SignOutButtonProps = {
  /** Button label (defaults to "Sign out"). */
  children?: React.ReactNode;
  /** Where to navigate after sign-out (same-origin/relative only). */
  redirectTo?: string;
  /** Called after the session is cleared, never after a sign-out that failed. */
  onSignedOut?: () => void;
  /**
   * Show the message of a failed sign-out in a place of your own: called with it, and with null when it no longer
   * applies. Show it in an element with `role="alert"`, as the button does, so that a screen reader speaks it. Without
   * this the button shows the message right after itself.
   */
  onErrorChange?: (message: string | null) => void;
  className?: string;
};

/**
 * Standalone sign-out button. Clears the session, then notifies and redirects
 * (same-origin/relative targets only). A sign-out that failed stays on the page
 * and shows why. For a menu with avatar + sign-out, use <UserButton/> instead.
 */
export function SignOutButton({ children, redirectTo, onSignedOut, onErrorChange, className }: SignOutButtonProps) {
  const slot = useSlot();
  const t = useT();
  const { signOut, pending, error } = useSignOutAction(() => {
    onSignedOut?.();
    safeRedirect(redirectTo);
  });
  const report = React.useRef(onErrorChange);
  report.current = onErrorChange;
  // In braces: what the host's callback returns is no clean-up of this effect.
  React.useEffect(() => { report.current?.(error); }, [error]);
  // No busy label of its own: show a spinner beside the same label when busy.
  const content = children ?? t('signOut.button');

  return (
    <>
      <button
        type="button"
        className={slot(className ?? 'ba-button')}
        disabled={pending}
        aria-busy={pending || undefined}
        data-testid="signout-button"
        onClick={() => void signOut()}
      >
        <Busy busy={pending} label={content}>{content}</Busy>
      </button>
      {!onErrorChange && <FormError>{error}</FormError>}
    </>
  );
}
