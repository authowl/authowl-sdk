'use client';
import { useSlot } from '../elements';
import * as React from 'react';
import type { EmailAuthData, TwoFactorRedirectData } from '@authowl/core';
import { useAuthClient, useSignIn } from '../hooks';
import { useT } from '../i18n';
import { useSubmitAction } from './use-submit-action';
import { Busy } from './Spinner';
import { AUTH_CHALLENGE_ACTIONS, useAuthChallenge } from './AuthChallenge';
import { useAuthCardPending } from './AuthCardLock';
import { EmailCodeStep } from './EmailCodeStep';
import { FormError } from './FormError';

/**
 * The verification step of <SignUp/> and <SignIn/>: prove the address with a
 * code, then sign in through the ordinary password door. Verifying signs nobody
 * in, so without this the user would type the same password again.
 *
 * The code is spent once it is accepted, so nothing after that returns to the
 * code field: a sign-in that could not be completed is retried on its own.
 */
export function VerifyAndSignIn({ email, password, sent, onSignedIn, onReset }: {
  email: string;
  /** Held in memory by the calling form, and sent only in request bodies. */
  password: string;
  sent?: boolean;
  /** `data` is null when the session was confirmed after an unanswered request. */
  onSignedIn: (data: EmailAuthData | TwoFactorRedirectData | null) => void | Promise<void>;
  /** Opens the reset form, where the surface has one. */
  onReset?: () => void;
}) {
  const slot = useSlot();
  const t = useT();
  const client = useAuthClient();
  const { signIn } = useSignIn();
  const { pending, error, run } = useSubmitAction();
  const locked = useAuthCardPending(pending);
  const authChallenge = useAuthChallenge();
  const [verified, setVerified] = React.useState(false);
  const [refused, setRefused] = React.useState(false);

  const signInNow = () => run(
    () => authChallenge.run(AUTH_CHALLENGE_ACTIONS.signIn, (options) => signIn({ email, password }, options)),
    {
      failure: t('signIn.error.failed'),
      // The address is proven and this password does not open it: the account
      // keeps another one, or none. Only a reset helps, so say that. Any other
      // failure says nothing about the password, and keeps its own copy.
      intercept: (refusal) => {
        const wrongPassword = refusal.code === 'INVALID_EMAIL_OR_PASSWORD';
        setRefused(wrongPassword);
        return wrongPassword;
      },
      onSuccess: (res) => onSignedIn(res.data),
      recovery: { client, account: { email }, onSignedIn: () => onSignedIn(null) },
    },
  );

  return (
    <>
      {!verified ? (
        <EmailCodeStep
          email={email}
          sent={sent}
          password={password}
          onDone={() => {
            setVerified(true);
            void signInNow();
          }}
        />
      ) : refused ? (
        <div className={slot('ba-fields')} data-testid="verify-reset-password">
          <p role="status" className={slot('ba-muted')}>{t('verifyCode.resetToSignIn')}</p>
          {onReset && (
            <button type="button" className={slot('ba-button')} onClick={onReset}>{t('signIn.forgotTitle')}</button>
          )}
        </div>
      ) : (
        <div className={slot('ba-fields')} data-testid="verify-signing-in">
          <p role="status" className={slot('ba-success')}>{t('verifyCode.done')}</p>
          <FormError>{error}</FormError>
          <button
            type="button"
            className={slot('ba-button')}
            disabled={locked}
            aria-busy={pending || undefined}
            onClick={() => void signInNow()}
          >
            <Busy busy={pending} label={t('signIn.submitPending')}>{t('signIn.submit')}</Busy>
          </button>
        </div>
      )}
      {authChallenge.control}
    </>
  );
}
