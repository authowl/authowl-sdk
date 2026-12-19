/**
 * AO-316: one policy for a sign-in whose answer never arrived.
 *
 * The client stops waiting at its deadline, but the server can finish the
 * sign-in after that, so a transport failure is never "wrong code" and never a
 * plain failure either. Every drop-in form, web and native, settles a failed
 * sign-in through this one module, so the precondition, the re-check and the
 * copy it leads to are decided here and nowhere else.
 */

import type { AuthClientError, AuthUser, SessionState } from './client';
import { isOutcomeUnknown } from './http-client';

/** What {@link AuthOwlClient.checkSignIn} learned. */
export type SignInCheck = 'signed-in' | 'signed-out' | 'unknown';

/**
 * The account a sign-in named. A check accepts a session only when its user is
 * this account; anyone else's session is `'unknown'`, never a success.
 */
export type SignInAccount =
  | { email: string }
  | { username: string }
  | { phoneNumber: string };

/** @internal The confirmed outcome after an unanswered sign-in: this browser has no session. */
export const SIGN_IN_NOT_COMPLETED = 'SIGN_IN_NOT_COMPLETED';
/** @internal The outcome of a sign-in could not be confirmed either way. */
export const SIGN_IN_UNCONFIRMED = 'SIGN_IN_UNCONFIRMED';

/** @internal What the sign-in policy needs from a client. */
export type SignInCheckClient = {
  sessionStore: { getSnapshot(): Pick<SessionState, 'data' | 'error' | 'isPending'> };
  checkSignIn(account?: SignInAccount): Promise<SignInCheck>;
};

/** @internal How one failed sign-in settled. */
export type SignInSettlement = {
  /** The re-check's answer; null when none ran. `'signed-in'` is already finished. */
  check: SignInCheck | null;
  /**
   * What to show when not signed in: the server's own answer, or a status-0
   * error coded {@link SIGN_IN_NOT_COMPLETED} or {@link SIGN_IN_UNCONFIRMED}.
   */
  error: AuthClientError;
};

/** @internal One submit of a drop-in sign-in form. */
export type SignInAttempt = {
  /** The server answered without an error: no earlier attempt is still open. */
  answered(): void;
  /**
   * Settle a failed answer. Calls `onChecking` before a re-check that follows
   * an unanswered request. Never rejects.
   */
  settle(error: AuthClientError, onChecking?: () => void): Promise<SignInSettlement>;
};

/** @internal The sign-in attempts of one drop-in form. */
export type SignInAttempts = {
  /**
   * Call at SUBMIT, before the request leaves. Only a store that had settled
   * with no session, and no failed read, can tell that a session it finds came
   * from this attempt; from any other state a session may predate the attempt,
   * so nothing is re-checked and the transport copy stands. A React Native app
   * that never subscribes to the session store (no `useSession` or `useAuth`)
   * never settles it, so its forms never re-check.
   */
  begin(client: SignInCheckClient, account?: SignInAccount): SignInAttempt;
};

/**
 * @internal Used by the drop-in forms of `@authowl/react` and
 * `@authowl/react-native`; exported only so they share one policy, and not a
 * public contract. Headless code needs `isOutcomeUnknown` and `checkSignIn`.
 *
 * The sign-in attempts of one form. Holds the one piece of state that spans
 * attempts: whether an earlier attempt's outcome is still open, because its
 * re-check got no answer either. While it is, the next failure asks again
 * before it shows anything, a refusal included: a code the earlier attempt
 * spent is refused while that very attempt's session may be here. Only a
 * confirmed sign-in replaces a refusal; any other answer leaves it as given.
 */
export function createSignInAttempts(): SignInAttempts {
  let open = false;
  return {
    begin(client, account) {
      const snapshot = client.sessionStore.getSnapshot();
      const checkable = !snapshot.isPending && !snapshot.error && snapshot.data === null;
      return {
        answered() {
          open = false;
        },
        async settle(error, onChecking) {
          const unanswered = isOutcomeUnknown(error);
          if (!checkable || !(unanswered || open)) return { check: null, error };
          if (unanswered) onChecking?.();
          const check = await client.checkSignIn(account);
          open = check === 'unknown';
          if (check === 'unknown' && unanswered) return { check, error: coded(SIGN_IN_UNCONFIRMED) };
          if (check === 'signed-out' && unanswered) return { check, error: coded(SIGN_IN_NOT_COMPLETED) };
          // An answer the server gave stands: only a confirmed sign-in replaces it.
          return { check, error };
        },
      };
    },
  };
}

function coded(code: string): AuthClientError {
  return { status: 0, code };
}

/** Whether `user` is the account a sign-in named, compared as the server stores it. */
export function isSignInAccount(user: AuthUser, account: SignInAccount): boolean {
  if ('email' in account) return sameText(user.email, account.email);
  if ('username' in account) return sameText(user.username, account.username);
  // Only the submitted side is normalized: phone sign-in always stores `+20...`,
  // and the server holds that a stored national spelling is another number.
  return !!user.phoneNumber && user.phoneNumber === phoneKey(account.phoneNumber);
}

function sameText(stored: string | null | undefined, submitted: string): boolean {
  return !!stored && stored.trim().toLowerCase() === submitted.trim().toLowerCase();
}

/**
 * A submitted phone sign-in number as the server stores it. Phone sign-in takes
 * Egyptian mobiles, and the server keeps every spelling of one (`010...`,
 * `0020...`, `+20 (0)10...`) as `+2010...`; anything else must already be E.164.
 */
function phoneKey(value: string): string {
  const compact = value.replace(/[\s()-]/g, '').replace(/^00/, '+').replace(/^\+200(?=1)/, '+20');
  return compact.startsWith('0') ? `+20${compact.slice(1)}` : compact;
}
