/**
 * AO-316: a sign-in whose request went unanswered may have signed the user in.
 *
 * The policy (when to ask the server, which session counts, what the answer
 * means) is `createSignInAttempts` in core, shared with the web forms. This
 * hook only holds one screen's attempts across its re-renders.
 */

import { useRef } from 'react';
import {
  createSignInAttempts,
  type AuthActionResult,
  type AuthClientError,
  type SignInAccount,
  type SignInAttempts,
  type SignInCheckClient,
} from '@authowl/core/native';

export type SignInAttemptResult<T> = {
  result: AuthActionResult<T>;
  /** The server did sign `account` in after an unanswered request; already finished. */
  signedIn: boolean;
  /** What to show when the action failed and did not end signed in. */
  error: AuthClientError | null;
};

/**
 * Run session-establishing actions for one screen. Each call reads the session
 * store before the request leaves, and settles a failure through core: a
 * session that may predate the attempt, or that belongs to another account,
 * is never reported as this attempt's success.
 */
export function useSignInAttempt(client: SignInCheckClient) {
  const attempts = useRef<SignInAttempts | null>(null);
  return async <T>(
    action: () => Promise<AuthActionResult<T>>,
    account: SignInAccount | undefined,
    onChecking: () => void,
  ): Promise<SignInAttemptResult<T>> => {
    const attempt = (attempts.current ??= createSignInAttempts()).begin(client, account);
    const result = await action();
    if (result.error === null) {
      attempt.answered();
      return { result, signedIn: false, error: null };
    }
    const { check, error } = await attempt.settle(result.error, onChecking);
    return { result, signedIn: check === 'signed-in', error: check === 'signed-in' ? null : error };
  };
}
