'use client';
import { useSignOut } from '../hooks';
import { useT } from '../i18n';
import { useSubmitAction } from './use-submit-action';

/**
 * Sign out, and say so when it failed: the session is still live then, so the user stays where they are and can try again.
 * `onSignedOut` runs only after a success.
 */
export function useSignOutAction(onSignedOut?: () => void) {
  const { signOut } = useSignOut();
  const { pending, error, run } = useSubmitAction();
  const t = useT();
  const failure = t('signOut.error');
  return {
    pending,
    error,
    signOut: () => run(() => signOut(), { failure, mapError: () => failure, onSuccess: onSignedOut }),
  };
}
