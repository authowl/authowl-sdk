'use client';
import { useSlot } from '../elements';
import * as React from 'react';
import { useEmailVerification } from '../hooks';
import { useT, richMessage, Bidi } from '../i18n';
import { useSubmitAction, type UseSubmitActionResult } from './use-submit-action';
import { Busy } from './Spinner';
import { AUTH_CHALLENGE_ACTIONS, useAuthChallenge } from './AuthChallenge';
import { AuthField } from './AuthField';
import { CodeInput, CodeSuccess } from './CodeInput';
import { VerifiedNotice } from './VerifiedNotice';
import { useAuthCardPending } from './AuthCardLock';
import { FormError } from './FormError';

type EmailCodeStepProps = {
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
  /**
   * Runs once the server accepted the code. A signed-in caller has already
   * replaced this step by then: the session store learns of it first.
   */
  onDone?: () => void;
};

/** What a card must own itself, because a config refetch remounts its content. */
export type CardAction = {
  submit: UseSubmitActionResult;
  challenge: ReturnType<typeof useAuthChallenge>;
};

/** {@link EmailCodeForm} for a surface that stays mounted, so the step can own its action. */
export function EmailCodeStep(props: EmailCodeStepProps) {
  return <EmailCodeForm {...props} submit={useSubmitAction()} challenge={useAuthChallenge()} />;
}

/**
 * Prove an email address with a typed code. Internal: every surface that asks
 * for it renders this one step.
 *
 * It mails only when the user presses a button, never because it rendered. A
 * caller that knows a code is already on its way (a sign-up that requires
 * verification) passes `sent`, and the step opens at the code field.
 */
export function EmailCodeForm({
  email: knownEmail, sent: alreadySent = false, password, success, onDone, submit, challenge: authChallenge,
}: EmailCodeStepProps & CardAction) {
  const slot = useSlot();
  const t = useT();
  const { sendVerificationCode, verifyEmailCode } = useEmailVerification();
  const { pending, error, setError, run } = submit;
  const locked = useAuthCardPending(pending);
  const [typedEmail, setTypedEmail] = React.useState('');
  const [stage, setStage] = React.useState<'ask' | 'sent' | 'resent' | 'verified'>(alreadySent ? 'sent' : 'ask');
  const [code, setCode] = React.useState('');
  const email = knownEmail ?? typedEmail.trim();
  const address = { email: <strong><Bidi>{email}</Bidi></strong> };

  const asking = stage === 'ask';

  const send = () => void run(
    () => authChallenge.run(
      AUTH_CHALLENGE_ACTIONS.verifyEmail,
      (options) => sendVerificationCode({ email, type: 'email-verification' }, options),
    ),
    {
      failure: t('emailOtp.error.sendFailed'),
      onSuccess: () => {
        // The new code replaces the old one, so what was typed is dead.
        setCode('');
        setStage(asking ? 'sent' : 'resent');
      },
    },
  );
  const verify = async () => {
    let accepted = false;
    await run(() => verifyEmailCode({ email, otp: code, ...(password ? { password } : {}) }), {
      failure: t('common.error.tryAgainOrNewCode', { action: t('verifyPending.resendCode') }),
      verifiesCode: true,
      // Out of guesses, this code is dead, and waiting does not help. The 429
      // of a lock is another answer, and keeps its own wait.
      mapError: (refusal) => refusal.code === 'TOO_MANY_ATTEMPTS' && refusal.status !== 429
        ? t('serverError.TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE')
        : null,
      onSuccess: () => { accepted = true; },
    });
    if (!accepted) return;
    // After the run, not in it: a card starts its sign-in here on the same `run`.
    onDone?.();
    setStage('verified');
  };

  if (stage === 'verified') {
    return (
      <VerifiedNotice testId="verify-code-success">
        <CodeSuccess /> {success ?? t('verifyCode.done')}
      </VerifiedNotice>
    );
  }

  return (
    <form
      method="post"
      className={slot('ba-fields')}
      data-testid={asking ? 'verify-code-send' : 'verify-code-pending'}
      onSubmit={(event) => {
        event.preventDefault();
        if (locked) return;
        if (asking) send();
        else void verify();
      }}
    >
      {!asking ? (
        <>
          <p role="status" className={slot('ba-muted')}>
            {richMessage(t(knownEmail === undefined ? 'verifyEmail.codeSent' : 'verifyPending.codeBody'), address)}
          </p>
          <label className={slot('ba-label')}>
            {t('verifyPending.codeLabel')}
            <CodeInput value={code} onChange={(value) => { setCode(value); setError(null); }}
              state={error ? 'error' : 'idle'} readOnly={locked} autoFocus={!alreadySent} />
          </label>
          {/* For a typed address the sentence above is all that is true. */}
          {stage === 'resent' && knownEmail !== undefined && (
            <p role="status" className={slot('ba-muted')}>{t('verifyPending.resent')}</p>
          )}
        </>
      ) : knownEmail === undefined ? (
        <AuthField
          field="email"
          label={t('common.emailLabel')}
          type="email"
          autoComplete="email"
          value={typedEmail}
          onChange={(event) => { setTypedEmail(event.target.value); setError(null); }}
          // Back to correct what was typed, not on the first visit.
          autoFocus={typedEmail !== ''}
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
        disabled={locked || (asking ? authChallenge.configPending : !code)}
        aria-busy={pending || undefined}
      >
        <Busy busy={pending} label={t(asking ? 'common.sending' : 'common.verifying')}>
          {t(asking ? 'emailOtp.requestSubmit' : 'emailOtp.verifySubmit')}
        </Busy>
      </button>
      {!asking && (
        <button
          type="button"
          className={slot('ba-link-button')}
          disabled={locked || authChallenge.configPending}
          // "Sent again" was about the mail before this one.
          onClick={() => { setStage('sent'); send(); }}
        >
          {t('verifyPending.resendCode')}
        </button>
      )}
      {!asking && knownEmail === undefined && (
        <button
          type="button"
          className={slot('ba-link-button')}
          disabled={locked}
          onClick={() => { setStage('ask'); setCode(''); setError(null); }}
        >
          {t('emailOtp.changeEmail')}
        </button>
      )}
    </form>
  );
}
