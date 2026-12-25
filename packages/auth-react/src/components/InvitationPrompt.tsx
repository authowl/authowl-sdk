'use client';
import { useSlot } from '../elements';
import * as React from 'react';
import { useOrganizationInvitation } from '../hooks';
import { useServerError, useT } from '../i18n';
import { FormError } from './FormError';
import { ModalSurface } from './ModalSurface';
import { useSignOutAction } from './use-sign-out-action';

/**
 * The one screen that turns an emailed organization invitation into a
 * membership.
 *
 * It is CONFIRMED rather than automatic, and the reason is not taste: accepting
 * can fail for reasons the user has to see and can act on - the organization is
 * at its member cap, the role no longer fits the claim budget, the invitation
 * expired, the session belongs to a different address. An automatic redeem has
 * nowhere to render any of that, which would recreate the very defect this fixes
 * (a flow that reports success and produces no membership) one layer up.
 *
 * `AuthOwlProvider` renders this, so an operator who mounts our components
 * anywhere gets a working invitation flow without adding a route. Headless
 * consumers pass `invitationPrompt={false}` and drive
 * {@link useOrganizationInvitation} themselves - they never import our
 * stylesheet, so the default modal would render unstyled for them.
 */
export function InvitationPrompt() {
  const slot = useSlot();
  const t = useT();
  const toMessage = useServerError();
  const { invitation, status, error, accept, dismiss, retry } = useOrganizationInvitation();
  const signOut = useSignOutAction();
  const headingId = React.useId();

  if (status === 'idle' || status === 'loading') return null;

  const message = (() => {
    switch (status) {
      case 'wrong_account':
        return t('organization.invitationPrompt.error.wrongAccount');
      case 'verify_email':
        return t('organization.invitationPrompt.error.verifyEmail');
      case 'gone':
        return t('organization.invitationPrompt.error.gone');
      case 'error':
        return toMessage(error, t('organization.invitationPrompt.error.generic'));
      default:
        return null;
    }
  })();

  const joining = status === 'joining';
  // A dead invitation and a wrong account both have nothing left to accept, so
  // the only honest control is the one that closes the notice.
  const canAccept = status === 'ready' || (status === 'error' && invitation !== null) || joining;

  return (
    <ModalSurface
      overlayClassName="ba-invitation-overlay"
      panelClassName="ba-invitation-panel"
      labelledBy={headingId}
      testId="authowl-invitation-prompt"
      onClose={dismiss}
    >
      <h2 id={headingId} className={slot('ba-title')}>
        {t('organization.invitationPrompt.title')}
      </h2>
      {invitation ? (
        <p className={slot('ba-subtitle')}>
          {t('organization.invitationPrompt.body', { organization: invitation.organizationName })}
        </p>
      ) : null}
      {message ? (
        <p className={slot('ba-error')} role="alert">
          {message}
        </p>
      ) : null}
      <FormError>{signOut.error}</FormError>
      <div className={slot('ba-invitation-actions')}>
        {status === 'error' && !invitation && (
          <button type="button" className={slot('ba-button')} onClick={retry}>{t('organization.retry')}</button>
        )}
        {canAccept ? (
          <button
            type="button"
            className={slot('ba-button')}
            onClick={() => void accept()}
            disabled={joining}
          >
            {joining
              ? t('organization.invitationPrompt.joining')
              : t('organization.invitationPrompt.accept')}
          </button>
        ) : null}
        {status === 'wrong_account' ? (
          // Deliberately keeps the claim: the invitation is still live and still
          // theirs to accept from the right account, so it must survive the
          // sign-out and reappear after they sign back in.
          <button type="button" className={slot('ba-button ba-button-secondary')} disabled={signOut.pending} onClick={() => void signOut.signOut()}>
            {t('organization.invitationPrompt.signOut')}
          </button>
        ) : null}
        <button type="button" className={slot('ba-button ba-button-secondary')} onClick={dismiss}>
          {t('organization.invitationPrompt.dismiss')}
        </button>
      </div>
    </ModalSurface>
  );
}
