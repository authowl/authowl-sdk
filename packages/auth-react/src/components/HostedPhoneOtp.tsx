'use client';
import { useSlot } from '../elements';
import * as React from 'react';
import {
  AKEDLY_PASSKEY_ALLOW,
  HOSTED_PHONE_OTP_POLLING,
  createIdempotencyKey,
  createSignInAttempts,
  isAkedlyWidgetMessage,
  trustedAkedlyIframeUrl,
  type PhoneOtpStartData,
  type SignInCheck,
} from '@authowl/core';
import { useAuthClient, useSignIn } from '../hooks';
import { useT } from '../i18n';
import { finishSignIn } from './finish-sign-in';
import { FormError } from './FormError';
import { Busy } from './Spinner';
import { useSubmitAction } from './use-submit-action';

type HostedAttempt = Extract<PhoneOtpStartData, { status: 'hosted' }>;

export function HostedPhoneOtp({
  attempt,
  connectionId,
  phoneNumber,
  consentVersion,
  redirectTo,
  onSignedIn,
  onMfaPasswordRequired,
  onStarted,
  onChangePhone,
}: {
  attempt: HostedAttempt;
  connectionId: string;
  phoneNumber: string;
  consentVersion?: number;
  redirectTo?: string;
  onSignedIn?: () => void;
  onMfaPasswordRequired?: () => void;
  onStarted: (data: PhoneOtpStartData | null) => void;
  onChangePhone: () => void;
}) {
  const slot = useSlot();
  const t = useT();
  const client = useAuthClient();
  const { completePhoneOtp: complete, startPhoneOtp: start } = useSignIn();
  const { pending, error, setError, run } = useSubmitAction();
  const [failed, setFailed] = React.useState(false);
  const iframeRef = React.useRef<HTMLIFrameElement>(null);
  const effectValues = React.useRef({ complete, client, onSignedIn, onMfaPasswordRequired });
  effectValues.current = { complete, client, onSignedIn, onMfaPasswordRequired };
  const failedMessage = t('phoneOtp.error.hostedFailed');
  const unconfirmedMessage = t('phoneOtp.error.hostedUnconfirmed');
  const notSignedInMessage = t('serverError.SIGN_IN_NOT_COMPLETED');
  const iframeUrl = React.useMemo(
    () => trustedAkedlyIframeUrl(attempt.iframeUrl),
    [attempt.iframeUrl],
  );

  React.useEffect(() => {
    if (iframeUrl === null) return undefined;
    let stopped = false;
    let polling = false;
    let polls = 0;
    // AO-316: a completion whose answer never arrived may still have signed the
    // user in, and it spends the attempt, so the next poll is refused. The
    // session store is read as the hosted step starts, this flow's submit;
    // core decides when to ask.
    // `recheck` is the last re-check's answer since a poll was last answered
    // without an error: such a poll proves the attempt was not spent.
    const signIn = createSignInAttempts().begin(effectValues.current.client, { phoneNumber });
    let recheck: SignInCheck | null = null;
    // A deadline that passes while a poll is out still shows its copy on time,
    // but the poll's answer can still finish the sign-in: a completion that
    // lands late may carry the session (AO-316).
    let inFlight = false;
    let expired = false;
    let pollTimer: number | undefined;
    let expiryTimer: number | undefined;
    let confirmationTimer: number | undefined;

    const clear = () => {
      if (pollTimer !== undefined) window.clearTimeout(pollTimer);
      if (expiryTimer !== undefined) window.clearTimeout(expiryTimer);
      if (confirmationTimer !== undefined) window.clearTimeout(confirmationTimer);
      window.removeEventListener('message', onMessage);
    };
    const fail = (message: string) => {
      if (stopped) return;
      stopped = true;
      clear();
      setFailed(true);
      setError(message);
    };
    const expire = (message: string) => {
      if (!inFlight) {
        fail(message);
        return;
      }
      if (expired) return;
      expired = true;
      clear();
      setFailed(true);
      setError(message);
    };
    // The completion bucket is shared per IP, including users behind carrier NAT.
    // A 429 mid-poll is therefore retryable like 5xx and network errors.
    const isTerminalCompletionFailure = (status: number | undefined) =>
      status !== undefined && status >= 400 && status < 500 && status !== 429;
    const poll = async () => {
      if (stopped) return;
      polls += 1;
      inFlight = true;
      const result = await effectValues.current.complete({
        phoneNumber,
        attemptId: attempt.attemptId,
        attemptToken: attempt.attemptToken,
        consentVersion,
      });
      if (stopped) return;
      let check: SignInCheck | null = null;
      if (result.error) {
        ({ check } = await signIn.settle(result.error));
        if (stopped) return;
      } else {
        signIn.answered();
        recheck = null;
      }
      inFlight = false;
      if (check !== null) recheck = check;
      const terminal = isTerminalCompletionFailure(result.error?.status);
      if (check === 'signed-in' || (!result.error && result.data?.status === true)) {
        stopped = true;
        clear();
        if (expired) {
          setFailed(false);
          setError(null);
        }
        await finishSignIn({
          sessionStore: effectValues.current.client.sessionStore,
          redirectTo,
          onSignedIn: effectValues.current.onSignedIn,
        });
      } else if (expired) {
        // The deadline's copy is already showing; this answer adds nothing.
        stopped = true;
      } else if (terminal) {
        if (result.error?.code === 'TWO_FACTOR_REQUIRED') {
          effectValues.current.onMfaPasswordRequired?.();
        }
        // After an unanswered poll the refusal is the spent attempt, not a
        // failed verification: say what the server confirmed, and only that.
        fail(recheck === 'signed-out'
          ? notSignedInMessage
          : recheck === 'unknown' ? unconfirmedMessage : failedMessage);
      } else if (polls >= HOSTED_PHONE_OTP_POLLING.maxAttempts) {
        fail(unconfirmedMessage);
      } else {
        pollTimer = window.setTimeout(
          () => { void poll(); },
          HOSTED_PHONE_OTP_POLLING.intervalMs,
        );
      }
    };
    function onMessage(event: MessageEvent) {
      if (stopped || !isAkedlyWidgetMessage(event, iframeRef.current)) return;
      if (event.data.type === 'AUTH_FAILED') {
        fail(failedMessage);
      } else if (!polling) {
        polling = true;
        // Bound elapsed time, including time spent awaiting slow requests.
        confirmationTimer = window.setTimeout(
          () => expire(unconfirmedMessage),
          HOSTED_PHONE_OTP_POLLING.intervalMs * HOSTED_PHONE_OTP_POLLING.maxAttempts,
        );
        pollTimer = window.setTimeout(
          () => { void poll(); },
          HOSTED_PHONE_OTP_POLLING.intervalMs,
        );
      }
    }

    window.addEventListener('message', onMessage);
    const expiresIn = attempt.expiresAt.getTime() - Date.now();
    if (expiresIn <= 0) fail(failedMessage);
    else expiryTimer = window.setTimeout(() => expire(failedMessage), expiresIn);
    return () => {
      stopped = true;
      clear();
    };
  }, [
    attempt,
    consentVersion,
    failedMessage,
    phoneNumber,
    redirectTo,
    setError,
    iframeUrl,
    notSignedInMessage,
    unconfirmedMessage,
  ]);

  if (iframeUrl === null) {
    return (
      <div className={slot('ba-fields')} data-testid="phoneotp-hosted">
        <FormError>{failedMessage}</FormError>
        <button type="button" className={slot('ba-link-button')} onClick={onChangePhone}>
          {t('phoneOtp.changePhone')}
        </button>
      </div>
    );
  }

  return (
    <div className={slot('ba-fields')} data-testid="phoneotp-hosted">
      <h2 className={slot('ba-title')}>{t('phoneOtp.title')}</h2>
      <div className={slot('ba-hosted-frame')}>
        <iframe
          ref={iframeRef}
          data-testid="phoneotp-hosted-frame"
          src={iframeUrl}
          title={t('phoneOtp.title')}
          {...(attempt.passkeys ? { allow: AKEDLY_PASSKEY_ALLOW } : {})}
        />
      </div>
      <FormError>{error}</FormError>
      {failed && (
        <button
          type="button"
          className={slot('ba-button')}
          disabled={pending}
          aria-busy={pending || undefined}
          onClick={() => {
            const idempotencyKey = createIdempotencyKey();
            void run(
              () => start({
                phoneNumber,
                akedlyWidget: { connectionId },
                idempotencyKey,
              }),
              {
                failure: failedMessage,
                onSuccess: (result) => onStarted(result.data),
              },
            );
          }}
        >
          <Busy busy={pending} label={t('common.sending')}>
            {t('phoneOtp.retryHosted')}
          </Busy>
        </button>
      )}
      <button type="button" className={slot('ba-link-button')} onClick={onChangePhone}>
        {t('phoneOtp.changePhone')}
      </button>
    </div>
  );
}
