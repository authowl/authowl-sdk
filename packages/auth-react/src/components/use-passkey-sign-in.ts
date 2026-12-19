'use client';
import { useAuthClient, useSignIn } from '../hooks';
import { useT } from '../i18n';
import { finishSignIn } from './finish-sign-in';
import type { UseSubmitActionResult } from './use-submit-action';

export function usePasskeySignIn(run: UseSubmitActionResult['run'], redirectTo?: string, onSignedIn?: () => void) {
  const client = useAuthClient();
  const { signInPasskey } = useSignIn();
  const t = useT();
  const finish = () => finishSignIn({ sessionStore: client.sessionStore, redirectTo, onSignedIn });
  return () => void run(signInPasskey, {
    failure: t('passkey.error.signInFailed'),
    // Dismissing the browser prompt resolves without data and is not a failure.
    onSuccess: (res) => {
      if (res.data) return finish();
    },
    // A passkey names no account before the ceremony, so only the store's
    // state at submit vouches for a session found after an unanswered verify.
    recovery: { client, onSignedIn: finish },
  });
}
