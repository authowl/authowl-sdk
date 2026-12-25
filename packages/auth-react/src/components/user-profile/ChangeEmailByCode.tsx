'use client';
import * as React from 'react';
import { emailChangeCatalogs, type EmailChangeMessageKey } from '@authowl/core/i18n/email-change';
import { isOutcomeUnknown, type AuthActionResult, type AuthClientError } from '@authowl/core';
import { useSlot } from '../../elements';
import { useAccount, useAuthClient } from '../../hooks';
import { Bidi, richMessage, useLocale, useT, type MessageKey } from '../../i18n';
import { FormError } from '../FormError';
import { Busy } from '../Spinner';
import type { FirstLoad } from './EmailSection';

/** The texts of refusals that the shared catalog has no true text for. */
const REFUSAL_TEXT: Partial<Record<string, MessageKey | EmailChangeMessageKey>> = {
  // This code is dead, and waiting does not help. A lock is a 429, and keeps its own wait.
  TOO_MANY_ATTEMPTS: 'serverError.TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE',
  EMAIL_ALREADY_IN_USE: 'serverError.USER_ALREADY_EXISTS',
  NO_CURRENT_EMAIL: 'userProfile.email.unavailable',
  EMAIL_MANAGED_BY_COMPANY: 'serverError.EMAIL_MANAGED_BY_COMPANY',
  EMAIL_CHANGE_PROOF_REQUIRED: 'serverError.EMAIL_CHANGE_PROOF_REQUIRED',
  EMAIL_IS_THE_SAME: 'serverError.EMAIL_IS_THE_SAME',
};

/** Refusals that say this page's picture of the user is old. */
const STALE = new Set([
  'EMAIL_CHANGE_PROOF_REQUIRED', 'EMAIL_IS_THE_SAME', 'EMAIL_VERIFICATION_REQUIRED', 'NO_CURRENT_EMAIL',
]);

/** Refusals that only another address, or a new start, can answer. */
const RESTART = new Set(['EMAIL_CHANGE_PROOF_REQUIRED', 'INVALID_EMAIL']);

const same = (a: string | null | undefined, b: string) => a?.toLowerCase() === b.toLowerCase();

/**
 * Change an email with a code from the current address and one from the new
 * address, or add a first one with only the second code. Loaded on demand by
 * the email row. It mails when the user presses a button, and the last digit of
 * the first code submits it, which mails the second.
 *
 * The server answers alike for a new address that another account uses, and
 * mails it nothing. So nothing here may say that a code was sent there.
 */
export function ChangeEmailByCode({
  email, CodeInput, MFAChallenge, VerifiedNotice, useStepUpAction,
}: { email: string | null | undefined } & FirstLoad) {
  const slot = useSlot();
  const shared = useT();
  const own = emailChangeCatalogs[useLocale()];
  const t = (key: MessageKey | EmailChangeMessageKey, params?: Record<string, string>) =>
    key in own ? own[key as EmailChangeMessageKey] : shared(key as MessageKey, params);
  const account = useAccount();
  const client = useAuthClient();
  const statusId = React.useId();
  const { pending, error, setError, run, stepUpRequired, resume, cancel } = useStepUpAction();
  const [stage, setStage] = React.useState<'address' | 'current' | 'new' | 'done'>('address');
  const [newEmail, setNewEmail] = React.useState('');
  const [code, setCode] = React.useState('');
  const [resent, setResent] = React.useState(false);

  const open = (next: typeof stage) => {
    setStage(next);
    setCode('');
    setResent(false);
  };

  const request = <T,>(
    action: () => Promise<AuthActionResult<T>>,
    failure: string,
    onSuccess: () => void,
  ) => void run(async () => {
    setResent(false);
    const result = await action();
    const refusal = result.error;
    if (!refusal) return result;
    if (refusal.status === 401 || STALE.has(refusal.code ?? '') || isOutcomeUnknown(refusal)) {
      // Not through the store first: a store read that gets no answer empties it,
      // and the whole page then shows a signed-in user as signed out.
      const read = await client.getSession({ query: { disableCookieCache: true } });
      if (!read.error) {
        await client.sessionStore.refresh();
        // The change was made, and only its answer was lost.
        if (stage === 'new' && same(read.data?.user.email, newEmail)) return { data: null, error: null };
      }
    }
    if (RESTART.has(refusal.code ?? '')) open('address');
    return result;
  }, { failure, verifiesCode: true, mapError, onSuccess });

  const mapError = ({ code: refused = '', status }: AuthClientError) => {
    if (status === 404) return t('userProfile.email.changeDisabled');
    const key = status === 429 ? undefined : REFUSAL_TEXT[refused];
    return key ? t(key) : null;
  };

  const sendFailed = t('emailOtp.error.sendFailed');
  const codeFailed = t('common.error.tryAgainOrNewCode', { action: t('verifyPending.resendCode') });
  const mailCurrent = () => request(() => account.sendCurrentEmailCode(), sendFailed, () => {
    open('current');
    setResent(stage === 'current');
  });
  const mailNew = (otp?: string) => request(
    () => account.requestEmailChange({ newEmail, ...(otp ? { otp } : {}) }),
    otp ? codeFailed : sendFailed,
    () => {
      open('new');
      setResent(stage === 'new');
    },
  );

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (stage === 'current') mailNew(code);
    else if (stage === 'new') {
      request(() => account.confirmEmailChange({ newEmail, otp: code }), codeFailed, () => open('done'));
    } else if (!email) mailNew();
    else if (same(email, newEmail)) setError(t('serverError.EMAIL_IS_THE_SAME'));
    else mailCurrent();
  };
  const back = () => {
    open('address');
    setError(null);
  };

  if (stepUpRequired) return <MFAChallenge variant="step-up" onVerified={resume} onCancel={cancel} />;
  if (stage === 'done') {
    // As the server keeps it. The session is read again only after this shows.
    return (
      <VerifiedNotice testId="email-changed">
        {richMessage(t('emailChange.done'), { email: <Bidi>{newEmail.toLowerCase()}</Bidi> })}
      </VerifiedNotice>
    );
  }

  const asking = stage === 'address';
  const line = (key: MessageKey | EmailChangeMessageKey, address?: string | null) => (
    <p className={slot('ba-muted')}>
      {richMessage(t(key), { email: <strong><Bidi>{address}</Bidi></strong> })}
    </p>
  );
  return (
    <form method="post" className={slot('ba-fields')} data-testid="change-email" data-stage={stage} onSubmit={submit}>
      {asking ? (
        <>
          {email && line('verifyCode.sendBody', email)}
          {email && line('userProfile.email.description')}
          <label className={slot('ba-label')}>
            {t(email ? 'userProfile.email.newLabel' : 'common.emailLabel')}
            <input
              className={slot('ba-input')}
              type="email"
              autoComplete="email"
              value={newEmail}
              onChange={(event) => { setNewEmail(event.target.value); setError(null); }}
              // Back to correct what was typed, not when the row opens.
              autoFocus={newEmail !== ''}
              required
            />
          </label>
        </>
      ) : (
        <>
          <div id={statusId} role="status">
            {stage === 'current' ? line('verifyPending.codeBody', email) : line('verifyEmail.codeSent', newEmail)}
          </div>
          <label className={slot('ba-label')}>
            {t('verifyPending.codeLabel')}
            <CodeInput key={stage} value={code} onChange={(value) => { setCode(value); setError(null); }}
              aria-describedby={statusId} state={error ? 'error' : 'idle'} readOnly={pending} autoFocus />
          </label>
          {resent && (
            <p role="status" className={slot('ba-muted')}>
              {t(stage === 'current' ? 'verifyPending.resent' : 'emailChange.askedAgain')}
            </p>
          )}
          {line(stage === 'current' ? 'emailChange.noAccess' : 'emailChange.noCode')}
          {stage === 'new' && line('emailChange.otherDevices')}
        </>
      )}
      <FormError>{error}</FormError>
      <button className={slot('ba-button')} type="submit" disabled={pending || !(asking ? newEmail : code)} aria-busy={pending || undefined}>
        <Busy busy={pending} label={t(asking ? 'common.sending' : 'common.verifying')}>
          {t(asking ? 'emailOtp.requestSubmit' : 'emailOtp.verifySubmit')}
        </Busy>
      </button>
      {!asking && (
        <>
          <button type="button" className={slot('ba-link-button')} disabled={pending}
            onClick={() => stage === 'current' ? mailCurrent() : mailNew()}>
            {t('verifyPending.resendCode')}
          </button>
          <button type="button" className={slot('ba-link-button')} disabled={pending} onClick={back}>
            {t(stage === 'current' ? 'common.cancel' : 'emailOtp.changeEmail')}
          </button>
        </>
      )}
    </form>
  );
}
