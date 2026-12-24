'use client';
import { useSlot } from '../elements';
import * as React from 'react';
import { useEmailVerification } from '../hooks';
import { useT, richMessage, Bidi } from '../i18n';
import { useSubmitAction } from './use-submit-action';
import { Busy } from './Spinner';
import { AUTH_CHALLENGE_ACTIONS, useAuthChallenge } from './AuthChallenge';
import { EmailCodeStep } from './EmailCodeStep';
import { useAuthCardPending } from './AuthCardLock';
import { FormError } from './FormError';

export type VerificationPendingProps = {
  /** The address the verification link or code was sent to. */
  email: string;
  /** Where the link should land after confirming (your <VerifyEmail/> page). */
  callbackURL?: string;
  /** Ownership-verification ceremony selected by the AuthOwl project. */
  method?: 'link' | 'code';
};

/**
 * "Check your email" panel shown after a sign-up that requires verification. With
 * `method="code"` the user types the emailed code; with `"link"` they can resend
 * the link. Either way the mail was sent by the sign-up, and rendering this sends
 * nothing.
 */
export function VerificationPending({ method = 'link', ...props }: VerificationPendingProps) {
  const t = useT();
  return method === 'code'
    ? <EmailCodeStep email={props.email} sent success={t('verifyEmail.success')} />
    : <LinkPending {...props} />;
}

function LinkPending({ email, callbackURL }: Omit<VerificationPendingProps, 'method'>) {
  const slot = useSlot();
  const t = useT();
  const { sendVerificationEmail } = useEmailVerification();
  const { pending, error, run } = useSubmitAction();
  const locked = useAuthCardPending(pending);
  const authChallenge = useAuthChallenge();
  const [resent, setResent] = React.useState(false);

  return (
    <div className={slot('ba-fields')} data-testid="verify-pending">
      <p role="status" className={slot('ba-muted')}>
        {richMessage(t('verifyPending.body'), {
          email: (
            <strong>
              <Bidi>{email}</Bidi>
            </strong>
          ),
        })}
      </p>
      {resent && <p role="status" className={slot('ba-muted')}>{t('verifyPending.resent')}</p>}
      {authChallenge.control}
      <FormError>{error}</FormError>
      <button
        type="button"
        className={slot('ba-link-button')}
        disabled={locked || authChallenge.configPending}
        aria-busy={pending || undefined}
        onClick={() =>
          void run(() => authChallenge.run(AUTH_CHALLENGE_ACTIONS.verifyEmail, (options) => sendVerificationEmail({ email, callbackURL }, options)), {
            failure: t('verifyPending.error.resendFailed'),
            onSuccess: () => setResent(true),
          })
        }
      >
        <Busy busy={pending} label={t('common.sending')}>{t('verifyPending.resendButton')}</Busy>
      </button>
    </div>
  );
}
