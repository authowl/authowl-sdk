'use client';
import { useSlot } from '../elements';
import * as React from 'react';
import { usePasskeys, useUser } from '../hooks';
import { useT, type MessageKey } from '../i18n';
import { useSubmitAction } from './use-submit-action';
import { needsEmailVerification } from './auth-state';
import { EmailCodeStep } from './EmailCodeStep';
import { Busy } from './Spinner';
import { FormError } from './FormError';

export type PasskeyOfferProps = {
  /**
   * Continue. `added` says which outcome it was, so a caller can remember a
   * decline differently from an enrolment - a decline is worth asking about
   * again eventually; an enrolment never is.
   */
  onComplete: (added: boolean) => void;
  /**
   * Which moment this is, which decides the copy only. REQUIRED: a default
   * would hand a consumer registration copy in a sign-in flow silently.
   *
   *  - `sign-up`  the last step of registration, turning a fresh account into a
   *               passkey account.
   *  - `sign-in`  offered once to a returning user who signed in another way, so
   *               the next visit needs no password.
   */
  variant: 'sign-up' | 'sign-in';
  /** Heading override; defaults to the variant's own copy. */
  title?: string;
};

/** One place the two moments' copy is chosen, so neither borrows the other's. */
const COPY: Record<
  PasskeyOfferProps['variant'],
  Record<'title' | 'body' | 'submit' | 'skip' | 'failed', MessageKey>
> = {
  'sign-up': {
    title: 'signUp.passkeyTitle',
    body: 'signUp.passkeyDescription',
    submit: 'signUp.passkeySubmit',
    skip: 'signUp.passkeySkip',
    failed: 'signUp.error.passkeyFailed',
  },
  'sign-in': {
    title: 'passkeyOffer.title',
    body: 'passkeyOffer.description',
    submit: 'passkeyOffer.submit',
    skip: 'passkeyOffer.skip',
    failed: 'passkeyOffer.error',
  },
};

/**
 * The "add a passkey to this device" step.
 *
 * DECLINING IS A FIRST-CLASS OUTCOME, not an escape hatch: skip calls the same
 * `onComplete` as success, so the flow it interrupts always continues. The same
 * is true of a failed ceremony - the error is shown, and the user can still move
 * on. Nothing here may strand someone who is already signed in.
 *
 * A user whose email is not verified cannot register a passkey yet, so they are
 * offered the code first, in the same place and just as skippable. The session
 * store learns of the verification, and the passkey button takes over.
 */
export function PasskeyOffer({ onComplete, variant, title }: PasskeyOfferProps) {
  const slot = useSlot();
  const t = useT();
  const { addPasskey } = usePasskeys();
  const { user } = useUser();
  const { pending, error, run } = useSubmitAction();
  const copy = COPY[variant];

  return (
    <div className={slot('ba-fields')} data-testid="passkey-offer">
      <h3 className={slot('ba-title')}>{title ?? t(copy.title)}</h3>
      {needsEmailVerification(user) ? (
        <>
          <p className={slot('ba-muted')}>{t('verifyCode.passkey')}</p>
          <EmailCodeStep key={user.email} email={user.email} />
        </>
      ) : (
        <>
          <p className={slot('ba-muted')}>{t(copy.body)}</p>
          <FormError>{error}</FormError>
          <button
            className={slot('ba-button')}
            type="button"
            disabled={pending}
            aria-busy={pending || undefined}
            onClick={() => void run(() => addPasskey(), {
              failure: t(copy.failed),
              onSuccess: () => onComplete(true),
            })}
          >
            <Busy busy={pending} label={t('passkey.waiting')}>{t(copy.submit)}</Busy>
          </button>
        </>
      )}
      <button className={slot('ba-link-button')} type="button" disabled={pending} onClick={() => onComplete(false)}>
        {t(copy.skip)}
      </button>
    </div>
  );
}
