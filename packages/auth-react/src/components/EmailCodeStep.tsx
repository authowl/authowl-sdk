'use client';
import { useSlot } from '../elements';
import * as React from 'react';
import { useEmailVerification } from '../hooks';
import { useT, richMessage, Bidi } from '../i18n';
import { useSubmitAction } from './use-submit-action';
import { Busy } from './Spinner';
import { AUTH_CHALLENGE_ACTIONS, useAuthChallenge } from './AuthChallenge';
import { AuthField } from './AuthField';
import { CodeInput, CodeSuccess } from './CodeInput';
import { useAuthCardPending } from './AuthCardLock';
import { FormError } from './FormError';

/**
 * Prove an email address with a typed code. Internal: every surface that asks
 * for it renders this one step.
 *
 * It mails only when the user presses a button, never because it rendered. A
 * caller that knows a code is already on its way (a sign-up that requires
 * verification) passes `sent`, and the step opens at the code field.
 */
export function EmailCodeStep({ email: knownEmail, sent: alreadySent = false, password, success, onDone }: {
  /** The address to prove. Left out, the step asks for it and stays neutral about whether it has an account. */
  email?: string;
  /** A code was mailed before this step rendered. */
  sent?: boolean;
  /**
   * The password this user just typed for this address, sent in the body of the
   * verify request only. Pass it at sign-up and sign-in, nowhere else. A server
   * that does not know the field ignores it.
   */
  password?: string;
  /** Localized confirmation; defaults to "Your email is verified." */
  success?: string;
  /** Runs after the server accepted the code, while the step is still busy. */
  onDone?: () => void | Promise<void>;
}) {
  const slot = useSlot();
  const t = useT();
  const { sendVerificationCode, verifyEmailCode } = useEmailVerification();
  const { pending, error, setError, run } = useSubmitAction();
  const locked = useAuthCardPending(pending);
  const authChallenge = useAuthChallenge();
  const [typedEmail, setTypedEmail] = React.useState('');
  const [sent, setSent] = React.useState(alreadySent);
  const [resent, setResent] = React.useState(false);
  const [code, setCode] = React.useState('');
  const [verified, setVerified] = React.useState(false);
  const email = knownEmail ?? typedEmail.trim();
  const address = { email: <strong><Bidi>{email}</Bidi></strong> };

  const send = () => {
    if (locked) return;
    void run(
      () => authChallenge.run(
        AUTH_CHALLENGE_ACTIONS.verifyEmail,
        (options) => sendVerificationCode({ email, type: 'email-verification' }, options),
      ),
      {
        failure: t(sent ? 'verifyPending.error.resendFailed' : 'emailOtp.error.sendFailed'),
        onSuccess: () => {
          // The new code replaces the old one, so what was typed is dead.
          setCode('');
          setResent(sent);
          setSent(true);
        },
      },
    );
  };

  if (verified) {
    return (
      <p className={slot('ba-success')} role="status" data-testid="verify-code-success">
        <CodeSuccess /> {success ?? t('verifyCode.done')}
      </p>
    );
  }

  if (!sent) {
    return (
      <form
        method="post"
        className={slot('ba-fields')}
        data-testid="verify-code-send"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        {knownEmail === undefined ? (
          <AuthField
            label={t('common.emailLabel')}
            type="email"
            autoComplete="email"
            value={typedEmail}
            onChange={(event) => { setTypedEmail(event.target.value); setError(null); }}
            required
          />
        ) : (
          <p className={slot('ba-muted')}>{richMessage(t('verifyCode.sendBody'), address)}</p>
        )}
        {authChallenge.control}
        <FormError>{error}</FormError>
        <button
          className={slot('ba-button')}
          type="submit"
          disabled={locked || authChallenge.configPending}
          aria-busy={pending || undefined}
        >
          <Busy busy={pending} label={t('common.sending')}>{t('verifyCode.send')}</Busy>
        </button>
      </form>
    );
  }

  return (
    <form
      method="post"
      className={slot('ba-fields')}
      data-testid="verify-code-pending"
      onSubmit={(event) => {
        event.preventDefault();
        if (locked) return;
        void run(
          () => verifyEmailCode({ email, otp: code, ...(password ? { password } : {}) }),
          {
            failure: t('common.error.tryAgainOrNewCode', { action: t('verifyPending.resendCode') }),
            verifiesCode: true,
            // Out of guesses, this code is dead, and waiting does not help. The
            // 429 of a lock is another answer, and keeps its own wait.
            mapError: (refusal) => refusal.code === 'TOO_MANY_ATTEMPTS' && refusal.status !== 429
              ? t('serverError.TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE')
              : null,
            onSuccess: async () => {
              await onDone?.();
              setVerified(true);
            },
          },
        );
      }}
    >
      <p role="status" className={slot('ba-muted')}>
        {richMessage(t(knownEmail === undefined ? 'verifyEmail.codeSent' : 'verifyPending.codeBody'), address)}
      </p>
      <label className={slot('ba-label')}>
        {t('verifyPending.codeLabel')}
        <CodeInput value={code} onChange={(value) => { setCode(value); setError(null); }}
          state={error ? 'error' : 'idle'} readOnly={locked} autoFocus={!alreadySent} />
      </label>
      {resent && <p role="status" className={slot('ba-muted')}>{t('verifyPending.resent')}</p>}
      {authChallenge.control}
      <FormError>{error}</FormError>
      <button
        className={slot('ba-button')}
        type="submit"
        disabled={locked || !code}
        aria-busy={pending || undefined}
      >
        <Busy busy={pending} label={t('common.verifying')}>
          {t('emailOtp.verifySubmit')}
        </Busy>
      </button>
      <button
        type="button"
        className={slot('ba-link-button')}
        disabled={locked || authChallenge.configPending}
        onClick={send}
      >
        {t('verifyPending.resendCode')}
      </button>
      {knownEmail === undefined && (
        <button
          type="button"
          className={slot('ba-link-button')}
          disabled={locked}
          onClick={() => { setSent(false); setResent(false); setCode(''); setError(null); }}
        >
          {t('emailOtp.changeEmail')}
        </button>
      )}
    </form>
  );
}
