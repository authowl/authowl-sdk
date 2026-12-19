'use client';
import * as React from 'react';
import { flushSync } from 'react-dom';
import {
  isOutcomeUnknown,
  type AuthActionResult,
  type AuthClientError,
  type AuthOwlClient,
  type SignInRecovery,
} from '@authowl/core';
import { useServerError, useT } from '../i18n';

/**
 * How a session-establishing action settles a request it abandoned (AO-316):
 * the client stopped waiting at its deadline, but the server may already have
 * signed the user in. A refusal would be a lie, and so would a plain failure.
 */
export type SignInRecoveryOptions = {
  client: Pick<AuthOwlClient, 'sessionStore' | 'recoverSignIn'>;
  /** Finish as signed in, exactly as the action's own success does. */
  onSignedIn: () => void | Promise<void>;
  /**
   * Localized copy when the server confirms this browser has no new session.
   * Defaults to `signIn.timeout.notSignedIn`; a code form says the code may
   * need replacing.
   */
  notSignedIn?: string;
};

/** Everything `run` needs besides the action itself. */
export type SubmitActionOptions<T> = {
  /** Generic, already-localized copy shown when the action fails. */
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
   * through `recovery.onSignedIn` when the server did sign the user in, instead
   * of reporting a failure.
   */
  recovery?: SignInRecoveryOptions;
};

export type UseSubmitActionResult = {
  /** True while an action is in flight (drives disabled buttons / busy labels). */
  pending: boolean;
  /** Successful action, including while its completion handoff is pending. */
  succeeded: boolean;
  /** The last surfaced error message, or null. */
  error: string | null;
  /**
   * The last run was a recovery action whose request went unanswered and that
   * did not end signed in. A code form offers a new code alongside the retry.
   */
  unanswered: boolean;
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
  const [unanswered, setUnanswered] = React.useState(false);
  // The last recovery could not reach the server either, so whether the earlier
  // attempt signed the user in is still open. The next failure asks again before
  // it shows anything, a definite refusal included: a code the abandoned attempt
  // consumed is refused while that very attempt's session may be here.
  const unsettled = React.useRef(false);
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
    async (action, { failure, onSuccess, mapError, intercept, keepPendingOnSuccess, trackSuccess, recovery }) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setSucceeded(false);
      setError(null);
      setUnanswered(false);
      setPending(true);
      try {
        // Read BEFORE the attempt. Only a page that held no session can tell
        // from finding one that this attempt signed the user in; anywhere else
        // the honest timeout copy stands.
        const canRecover = recovery !== undefined
          && recovery.client.sessionStore.getSnapshot().data === null;
        const res = await action();
        if (res?.error) {
          const abandoned = isOutcomeUnknown(res.error);
          if (recovery && canRecover && (abandoned || unsettled.current)) {
            if (abandoned) setError(t('signIn.timeout.checking'));
            const outcome = await recovery.client
              .recoverSignIn({ previousSessionId: null })
              .catch((): SignInRecovery => 'unknown');
            unsettled.current = outcome === 'unknown';
            if (outcome === 'signed-in') {
              setError(null);
              if (trackSuccess) flushSync(() => setSucceeded(true));
              await recovery.onSignedIn();
              if (!keepPendingOnSuccess) setPending(false);
              return;
            }
            if (abandoned) {
              setUnanswered(true);
              setError(outcome === 'signed-out'
                ? recovery.notSignedIn ?? t('signIn.timeout.notSignedIn')
                : toMessage(res.error, failure));
              setPending(false);
              return;
            }
          }
          // `setError(null)` above already cleared the previous message, so an
          // intercepted failure leaves no stale text behind the new UI.
          if (!intercept?.(res.error)) {
            setError(mapError?.(res.error) ?? toMessage(res.error, failure));
          }
          setPending(false);
          return;
        }
        unsettled.current = false;
        if (trackSuccess) flushSync(() => setSucceeded(true));
        await onSuccess?.(res ?? { data: null, error: null });
        // On a redirect-out success (SSO), keep the spinner up through the
        // navigation instead of flashing back to idle; everything else resets.
        if (!keepPendingOnSuccess) setPending(false);
      } catch {
        // Thrown errors (network, SDK internals) carry English messages -
        // surface the localized generic instead. Always re-enable so the user
        // can retry (keepPendingOnSuccess never suppresses a failure reset).
        setSucceeded(false);
        setError(failure);
        setPending(false);
      } finally {
        inFlight.current = false;
      }
    },
    [t, toMessage],
  );

  return { pending, succeeded, error, unanswered, setError, run };
}
