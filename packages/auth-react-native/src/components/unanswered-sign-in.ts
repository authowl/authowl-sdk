/**
 * AO-316: a sign-in whose request went unanswered may have signed the user in.
 *
 * The client stops waiting at its deadline, but the server can finish the
 * sign-in after that, so a timeout is never "wrong code" and never a plain
 * failure either. Ask the server before saying anything.
 */

import {
  isOutcomeUnknown,
  type AuthActionResult,
  type NativeAuthClient,
  type SignInRecovery,
} from '@authowl/core/native';

type RecoveryClient = Pick<NativeAuthClient, 'sessionStore' | 'recoverSignIn'>;

/**
 * Run a session-establishing action. When its outcome is unknown, call
 * `onChecking` and re-check the session; `recovery` is `'signed-in'` when the
 * server did sign the user in, already finished as a success would be. It is
 * `null` when the server answered or no re-check applies, which the caller
 * reports as before.
 */
export async function signInOrRecover<T>(
  client: RecoveryClient,
  action: () => Promise<AuthActionResult<T>>,
  onChecking: () => void,
): Promise<{ result: AuthActionResult<T>; recovery: SignInRecovery | null }> {
  // Read BEFORE the attempt. Only a screen that held no session can tell from
  // finding one that this attempt signed the user in.
  const canRecover = client.sessionStore.getSnapshot().data === null;
  const result = await action();
  if (!canRecover || !isOutcomeUnknown(result.error)) return { result, recovery: null };
  onChecking();
  const recovery = await client
    .recoverSignIn({ previousSessionId: null })
    .catch((): SignInRecovery => 'unknown');
  return { result, recovery };
}
