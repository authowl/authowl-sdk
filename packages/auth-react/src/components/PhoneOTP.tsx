'use client';
import { useSlot } from '../elements';
import * as React from 'react';
import {
  createIdempotencyKey,
  solvePhoneOtpChallenge,
  type PhoneOtpChallengeData,
  type PhoneOtpStartData,
} from '@authowl/core';
import { useAuthClient, usePublicConfig, useSignIn } from '../hooks';
import { Bidi, useT } from '../i18n';
import { useAuthOwlContext } from '../provider';
import { finishSignIn } from './finish-sign-in';
import { LegalConsentCheckbox } from './LegalConsentCheckbox';
import { Turnstile } from './Turnstile';
import { useSubmitAction } from './use-submit-action';
import { Busy } from './Spinner';
import { CodeInput, CodeSuccess } from './CodeInput';
import { useAuthCardPending } from './AuthCardLock';
import { FormError } from './FormError';
import { AuthField } from './AuthField';

export type PhoneOTPProps = {
  redirectTo?: string;
  onSignedIn?: () => void;
  /** Optional navigation affordance when embedded in another sign-in surface. */
  onBack?: () => void;
  /** Called when this phone belongs to an account that must use password + MFA. */
  onMfaPasswordRequired?: () => void;
};

type SendAttempt = { phoneNumber: string; idempotencyKey: string };
type HostedAttempt = Extract<PhoneOtpStartData, { status: 'hosted' }>;
type HostedAttemptState = { attempt: HostedAttempt; connectionId: string };
type GuardState =
  | { status: 'loading' }
  | { status: 'ready'; data: PhoneOtpChallengeData }
  | { status: 'error' };

const HostedPhoneOtp = React.lazy(async () => {
  const component = await import('./HostedPhoneOtp');
  return { default: component.HostedPhoneOtp };
});

/** Egyptian phone sign-in with managed Turnstile, retry-safe send, and code verification. */
export function PhoneOTP({
  redirectTo,
  onSignedIn,
  onBack,
  onMfaPasswordRequired,
}: PhoneOTPProps) {
  const slot = useSlot();
  const t = useT();
  const client = useAuthClient();
  const { sessionStore } = client;
  const { config, isLoading } = usePublicConfig();
  const { appearance } = useAuthOwlContext();
  const { preparePhoneOtp, startPhoneOtp, verifyPhoneOtp } = useSignIn();
  const { pending, succeeded: success, error, setError, run } = useSubmitAction();
  const locked = useAuthCardPending(pending);
  const [stage, setStage] = React.useState<'phone' | 'code' | 'hosted'>('phone');
  const [phoneNumber, setPhoneNumber] = React.useState('');
  const [code, setCode] = React.useState('');
  const [turnstileToken, setTurnstileToken] = React.useState<string | null>(null);
  const [guardState, setGuardState] = React.useState<GuardState>({ status: 'loading' });
  const [hostedAttempt, setHostedAttempt] = React.useState<HostedAttemptState | null>(null);
  const [accepted, setAccepted] = React.useState(false);
  const attempt = React.useRef<SendAttempt | null>(null);
  const guardRequest = React.useRef(0);
  const legal = config?.legal;
  const consentBlocked = Boolean(legal?.required && !accepted);
  const guard = guardState.status === 'ready' ? guardState.data : null;
  const turnstileBlocked = guardState.status === 'ready'
    && guardState.data.kind === 'authowl_turnstile'
    && !turnstileToken;
  const humanCheckError = t('phoneOtp.error.humanCheck');
  const consentVersion = legal?.required ? legal.version : undefined;

  const loadGuard = React.useCallback(async () => {
    const request = ++guardRequest.current;
    setGuardState({ status: 'loading' });
    setError(null);
    try {
      const result = await preparePhoneOtp();
      if (request !== guardRequest.current) return;
      if (result.error || !result.data) {
        setGuardState({ status: 'error' });
        setError(humanCheckError);
        return;
      }
      setGuardState({ status: 'ready', data: result.data });
    } catch {
      if (request !== guardRequest.current) return;
      setGuardState({ status: 'error' });
      setError(humanCheckError);
    }
  }, [humanCheckError, preparePhoneOtp, setError]);

  React.useEffect(() => {
    void loadGuard();
    return () => { guardRequest.current += 1; };
  }, [loadGuard]);

  const handleStartedAttempt = React.useCallback((
    data: PhoneOtpStartData | null,
    connectionId: string | null,
  ) => {
    if (!data) throw new Error('Phone OTP did not return an attempt.');
    if (data.status === 'pending') {
      setStage('code');
      return;
    }
    if (!connectionId) throw new Error('Hosted phone OTP did not return a connection.');
    setHostedAttempt({ attempt: data, connectionId });
    setStage('hosted');
  }, []);

  const changePhone = React.useCallback(() => {
    setStage('phone');
    setCode('');
    setHostedAttempt(null);
    setError(null);
    attempt.current = null;
  }, [setError]);

  if (isLoading) {
    return (
      <div className={slot('ba-fields')} data-testid="phoneotp-loading" aria-busy="true">
        <div className={slot('ba-skeleton')} />
        <div className={slot('ba-skeleton')} />
      </div>
    );
  }

  if (stage === 'code') {
    return (
      <form
        method="post"
        className={slot('ba-fields')}
        data-testid="phoneotp-code"
        onSubmit={(event) => {
          event.preventDefault();
          if (locked || success) return;
          const finish = () => finishSignIn({ sessionStore, redirectTo, onSignedIn });
          void run(
            () =>
              verifyPhoneOtp({
                phoneNumber,
                code,
                consentVersion: legal?.required ? legal.version : undefined,
              }),
            {
              failure: t('common.error.tryAgainOrNewCode', { action: t('phoneOtp.changePhone') }),
              mapError: (authError) => {
                if (authError.code === 'TWO_FACTOR_REQUIRED') {
                  onMfaPasswordRequired?.();
                }
                return null;
              },
              trackSuccess: true,
              verifiesCode: true,
              onSuccess: finish,
              recovery: {
                client,
                account: { phoneNumber },
                onSignedIn: finish,
                notSignedIn: t('signIn.timeout.codeNotConfirmed', { action: t('phoneOtp.changePhone') }),
              },
            },
          );
        }}
      >
        <h2 className={slot('ba-title')}>{t('phoneOtp.title')}</h2>
        <label className={slot('ba-label')}>
          {t('phoneOtp.codeLabel')} <Bidi>{phoneNumber}</Bidi>
          <CodeInput value={code} onChange={(value) => { setCode(value); setError(null); }}
            state={success ? 'success' : error ? 'error' : 'idle'} readOnly={locked} disabled={success} autoFocus />
        </label>
        {success && <CodeSuccess />}
        <FormError>{error}</FormError>
        <button
          className={slot('ba-button')}
          type="submit"
          disabled={locked || success || code.length !== 6}
          aria-busy={pending || undefined}
        >
          <Busy busy={pending} label={t('common.verifying')}>{t('phoneOtp.verifySubmit')}</Busy>
        </button>
        <button
          type="button"
          className={slot('ba-link-button')}
          onClick={() => {
            changePhone();
          }}
        >
          {t('phoneOtp.changePhone')}
        </button>
      </form>
    );
  }

  if (stage === 'hosted' && hostedAttempt) {
    return (
      <React.Suspense fallback={<div className={slot('ba-skeleton')} aria-busy="true" />}>
        <HostedPhoneOtp
          key={hostedAttempt.attempt.attemptId}
          attempt={hostedAttempt.attempt}
          connectionId={hostedAttempt.connectionId}
          phoneNumber={phoneNumber}
          consentVersion={consentVersion}
          redirectTo={redirectTo}
          onSignedIn={onSignedIn}
          onMfaPasswordRequired={onMfaPasswordRequired}
          onStarted={(data) => handleStartedAttempt(data, hostedAttempt.connectionId)}
          onChangePhone={changePhone}
        />
      </React.Suspense>
    );
  }

  return (
    <form
      method="post"
      className={slot('ba-fields')}
      data-testid="phoneotp-phone"
      onSubmit={(event) => {
        event.preventDefault();
        if (consentBlocked) {
          setError(t('signUp.error.consentRequired'));
          return;
        }
        // No guard yet means the challenge lookup is still in flight or failed.
        // Report the human-check error rather than falling through to the
        // generic "send failed" the submit path would otherwise produce.
        if (!guard || (guard.kind === 'authowl_turnstile' && !turnstileToken)) {
          setError(t('phoneOtp.error.humanCheck'));
          return;
        }
        if (!attempt.current || attempt.current.phoneNumber !== phoneNumber) {
          attempt.current = { phoneNumber, idempotencyKey: createIdempotencyKey() };
        }
        const idempotencyKey = attempt.current.idempotencyKey;
        let hostedConnectionId: string | null = null;
        void run(
          async () => {
            const selected = guard?.kind === 'akedly_shield_v1_2'
              ? await preparePhoneOtp()
              : null;
            if (selected?.error || (selected && !selected.data)) {
              setGuardState({ status: 'error' });
              throw new Error('Phone OTP guard could not be prepared.');
            }
            const current = selected?.data ?? guard;
            if (selected?.data) setGuardState({ status: 'ready', data: selected.data });
            if (current?.kind === 'akedly_shield_v1_2') {
              const akedlyShield = await solvePhoneOtpChallenge(current);
              return startPhoneOtp({ phoneNumber, akedlyShield, idempotencyKey });
            }
            if (current?.kind === 'akedly_widget_v2') {
              hostedConnectionId = current.connectionId;
              return startPhoneOtp({
                phoneNumber,
                akedlyWidget: { connectionId: current.connectionId },
                idempotencyKey,
              });
            }
            if (current?.kind === 'authowl_turnstile' && turnstileToken) {
              return startPhoneOtp({ phoneNumber, turnstileToken, idempotencyKey });
            }
            throw new Error('Phone OTP guard is unavailable.');
          },
          {
            failure: t('phoneOtp.error.sendFailed'),
            onSuccess: (result) => handleStartedAttempt(result.data, hostedConnectionId),
          },
        );
      }}
    >
      <h2 className={slot('ba-title')}>{t('phoneOtp.title')}</h2>
      <AuthField
        label={t('phoneOtp.phoneLabel')}
        field="phone"
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        placeholder="01xxxxxxxxx"
        value={phoneNumber}
        onChange={(event) => {
          setPhoneNumber(event.target.value);
          attempt.current = null;
        }}
        required
      />
      {legal && (
        <LegalConsentCheckbox
          legal={legal}
          accepted={accepted}
          onAcceptedChange={setAccepted}
          testId="phoneotp-consent"
        />
      )}
      {guard?.kind === 'authowl_turnstile' && (
        <Turnstile
          siteKey={config?.turnstileSiteKey ?? null}
          theme={appearance?.theme ?? config?.branding?.theme}
          onToken={setTurnstileToken}
          onUnavailable={() => setError(t('phoneOtp.error.humanCheck'))}
        />
      )}
      <FormError>{error}</FormError>
      {guardState.status === 'error' && (
        <button
          type="button"
          className={slot('ba-link-button')}
          onClick={() => { void loadGuard(); }}
        >
          {t('phoneOtp.retryHumanCheck')}
        </button>
      )}
      <button
        className={slot('ba-button')}
        type="submit"
        // Stays disabled until the server has told us which challenge applies:
        // `guard === null` is "unknown", not "no challenge required".
        disabled={
          pending
          || guardState.status !== 'ready'
          || turnstileBlocked
          || consentBlocked
        }
        aria-busy={pending || undefined}
      >
        <Busy busy={pending} label={t('common.sending')}>{t('phoneOtp.sendSubmit')}</Busy>
      </button>
      {onBack && (
        <button type="button" className={slot('ba-link-button')} onClick={onBack}>
          <span className={slot('ba-icon-back')} aria-hidden="true">←</span> {t('phoneOtp.backToSignIn')}
        </button>
      )}
    </form>
  );
}
