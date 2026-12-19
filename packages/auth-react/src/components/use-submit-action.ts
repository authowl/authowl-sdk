'use client';
import * as React from 'react';
import { flushSync } from 'react-dom';
import {
  createSignInAttempts,
  SIGN_IN_NOT_COMPLETED,
  type AuthActionResult,
  type AuthClientError,
  type SignInAccount,
  type SignInAttempts,
  type SignInCheckClient,
} from '@authowl/core';
import { useServerError, useT } from '../i18n';

/**
 * How a session-establishing action settles a request it abandoned (AO-316):
 * the client stopped waiting at its deadline, but the server may already have
 * signed the user in. A refusal would be a lie, and so would a plain failure.
 * `createSignInAttempts` in core owns when to ask and what the answer means.
 */
export type SignInRecoveryOptions = {
  client: SignInCheckClient;
  /** The account the action signs in to; a session for anyone else is no success. */
  account?: SignInAccount;
  /** Finish as signed in, exactly as the action's own success does. */
  onSignedIn: () => void | Promise<void>;
  /**
   * Localized copy when the server confirms this browser has no session.
   * Defaults to the catalog's copy for the code; a code form names the
   * control that gets a new code.
   */
  notSignedIn?: string;
};

/** Everything `run` needs besides the action itself. */
export type SubmitActionOptions<T> = {
  /**
   * Already-localized copy for a failure the server gave with no copy of its
   * own. Only a definite 4xx shows it; a transport failure, a 5xx or a throw
   * gets generic copy, so a verify form may pass its refusal here (AO-316).
   */
  failure: string;
  /** Commit success before the completion handoff, and roll back on failure. */
  trackSuccess?: boolean;
  onSuccess?: (res: AuthActionResult<T>) => void | Promise<void>;
  /**
   * Override the default code-based error message for an endpoint-specific
   * status (e.g. SSO's bare 404 = "no connection for this domain", which is
   * not a global server code). Return a message to use, or null to fall back
   * to the standard `useServerError` mapping.
   */
  mapError?: (error: AuthClientError) => string | null;
  /**
   * Take over a failure entirely instead of rendering it. Return true when the
   * caller has handled the error by swapping the UI (the second-factor step-up
   * prompt is the case this exists for), and no message is surfaced. Runs
   * before `mapError`, which only ever produces text.
   */
  intercept?: (error: AuthClientError) => boolean;
  /**
   * Keep `pending` true after a SUCCESSFUL action instead of resetting it -
   * for redirect-out actions (SSO) where the browser navigates away, so the
   * spinner persists through the navigation instead of flashing back to idle.
   * Error and throw paths still reset. Only safe when success always navigates
   * away; a success that stays on the page would leave a stuck spinner (which
   * is why magic-link/OTP, whose success swaps a view in place, do NOT set it).
   */
  keepPendingOnSuccess?: boolean;
  /**
   * The action ESTABLISHES a session (a sign-in, or a sign-in verify). When its
   * outcome is unknown (`isOutcomeUnknown`), say so, ask the server, and finish
   * through `recovery.onSignedIn` when the server did sign `recovery.account`
   * in, instead of reporting a failure.
   */
  recovery?: SignInRecoveryOptions;
  /**
   * The action verifies a code (AO-421). A 401 here is about the code only when
   * its error code has catalog copy; any other 401 shows `failure`, never the
   * server's own message. The session-binding refusal sends a bare
   * "Unauthorized", which reached users whenever HTTP/2 left no status text to
   * match it against.
   */
  verifiesCode?: boolean;
};

export type UseSubmitActionResult = {
  /** True while an action is in flight (drives disabled buttons / busy labels). */
  pending: boolean;
  /** Successful action, including while its completion handoff is pending. */
  succeeded: boolean;
  /** The last surfaced error message, or null. */
  error: string | null;
  /** Set/clear the error directly (e.g. an initial load outside `run`). */
  setError: (message: string | null) => void;
  /**
   * Run a client action and own the loading/error skeleton: clear the error, set
   * pending, await the action, surface `res.error` (or the thrown message) as
   * `failure`, and invoke `onSuccess` only on a clean result. Every sign-in
   * surface differs only in its action and success branch, so this keeps that
   * envelope in one place. Generic in the action's data type, so `onSuccess`
   * receives a fully-typed `res` without a cast.
   */
  run: <T>(
    action: () => Promise<AuthActionResult<T> | null | undefined>,
    opts: SubmitActionOptions<T>,
  ) => Promise<void>;
};

export function useSubmitAction(): UseSubmitActionResult {
  // Completion and Enter/click can arrive before React paints pending.
  const inFlight = React.useRef(false);
  const [succeeded, setSucceeded] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const attempts = React.useRef<SignInAttempts | null>(null);
  const toMessage = useServerError();
  const t = useT();

  React.useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) {
        inFlight.current = false;
        setPending(false);
        setSucceeded(false);
      }
    };
    window.addEventListener('pageshow', restore);
    return () => window.removeEventListener('pageshow', restore);
  }, []);

  const run = React.useCallback<UseSubmitActionResult['run']>(
    async (action, { failure, onSuccess, mapError, intercept, keepPendingOnSuccess, trackSuccess, recovery, verifiesCode }) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setSucceeded(false);
      setError(null);
      setPending(true);
      try {
        // At SUBMIT: only the store's state now can tell whether a session
        // found later came from this attempt.
        const attempt = recovery
          ? (attempts.current ??= createSignInAttempts()).begin(recovery.client, recovery.account)
          : null;
        const res = await action();
        if (res?.error) {
          const settled = attempt
            ? await attempt.settle(res.error, () => setError(t('signIn.timeout.checking')))
            : { check: null, error: res.error };
          if (settled.check === 'signed-in' && recovery) {
            setError(null);
            if (trackSuccess) flushSync(() => setSucceeded(true));
            await recovery.onSignedIn();
            if (!keepPendingOnSuccess) setPending(false);
            return;
          }
          const shown = settled.error;
          // `setError(null)` above already cleared the previous message, so an
          // intercepted failure leaves no stale text behind the new UI.
          if (!intercept?.(shown)) {
            setError(shown.code === SIGN_IN_NOT_COMPLETED && recovery?.notSignedIn
              ? recovery.notSignedIn
              : mapError?.(shown) ?? toMessage(
                verifiesCode && shown.status === 401 ? { ...shown, message: undefined } : shown,
                failure,
              ));
          }
          setPending(false);
          return;
        }
        attempt?.answered();
        if (trackSuccess) flushSync(() => setSucceeded(true));
        await onSuccess?.(res ?? { data: null, error: null });
        // On a redirect-out success (SSO), keep the spinner up through the
        // navigation instead of flashing back to idle; everything else resets.
        if (!keepPendingOnSuccess) setPending(false);
      } catch {
        // Thrown errors (network, SDK internals) carry English messages and
        // are never the server's answer, so they get the generic copy, never
        // `failure`, which on a verify form is a refusal (AO-316). Always
        // re-enable so the user can retry (keepPendingOnSuccess never
        // suppresses a failure reset).
        setSucceeded(false);
        setError(t('common.error.tryAgain'));
        setPending(false);
      } finally {
        inFlight.current = false;
      }
    },
    [t, toMessage],
  );

  return { pending, succeeded, error, setError, run };
}
