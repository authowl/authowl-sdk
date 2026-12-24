'use client';
import * as React from 'react';
import type { AuthClientError, EmailAuthData, TwoFactorRedirectData } from '@authowl/core';
import { useSlot } from '../elements';
import { useT } from '../i18n';
import { EmailCodeStep } from './EmailCodeStep';
import { Busy } from './Spinner';
import { FormError } from './FormError';

/**
 * Where <SignUp/> and <SignIn/> stand while an email is verified. It is a value
 * of their own step state, because the card remounts its content (a config
 * refetch, an enrolment hold) and a spent code must never be asked for again.
 *
 * - `verify-pending`  the code is asked for.
 * - `verified`        it was accepted; the sign-in with the typed password runs,
 *                     or can be retried.
 * - `reset-needed`    that password does not open the account; only a reset helps.
 * - `signed-in`       done: the card waits for the app to take over.
 */
export type VerifyStage = 'verify-pending' | 'verified' | 'reset-needed' | 'signed-in';

/** The address is proven and the server still refuses this password for good. */
export function needsPasswordReset({ code }: AuthClientError): boolean {
  return code === 'INVALID_EMAIL_OR_PASSWORD' || code === 'PASSWORD_RESET_REQUIRED';
}

/** The password was right, and the session waits for the account's second factor. */
export function needsSecondFactor(data: EmailAuthData | TwoFactorRedirectData | null): boolean {
  return !!data && 'twoFactorRedirect' in data;
}

/**
 * Prove the address with a code, then sign in through the ordinary password
 * door: verifying signs nobody in. The outcome is a heading, which takes focus
 * with the step, and that is what announces it.
 */
export function VerifyAndSignIn({ stage, email, password, sent, onSignIn, onReset, control, error, pending }: {
  stage: VerifyStage;
  email: string;
  /** Sent in the body of the verify request only. */
  password: string;
  /** The sign-up already mailed a code. */
  sent?: boolean;
  /** Runs once the code is accepted, and again on each retry. */
  onSignIn: () => void;
  /** Opens the reset form, where the caller has a reset page. */
  onReset?: () => void;
  /** The caller's own challenge, error and pending state, which outlive this content. */
  control: React.ReactNode;
  error: string | null;
  pending: boolean;
}) {
  const slot = useSlot();
  const t = useT();
  if (stage === 'verify-pending') return <EmailCodeStep email={email} sent={sent} password={password} onDone={onSignIn} />;
  const reset = stage === 'reset-needed';
  return (
    <div className={slot('ba-fields')} data-testid={`verify-${stage}`}>
      <h2 className={slot('ba-title')}>{t(reset ? 'verifyCode.resetToSignIn' : 'verifyCode.done')}</h2>
      {stage === 'verified' && (
        <>
          {control}
          <FormError>{error}</FormError>
          <button type="button" className={slot('ba-button')} disabled={pending} aria-busy={pending || undefined} onClick={onSignIn}>
            <Busy busy={pending} label={t('signIn.submitPending')}>{t('signIn.submit')}</Busy>
          </button>
        </>
      )}
      {reset && onReset && (
        <button type="button" className={slot('ba-button')} onClick={onReset}>{t('signIn.forgotTitle')}</button>
      )}
    </div>
  );
}
