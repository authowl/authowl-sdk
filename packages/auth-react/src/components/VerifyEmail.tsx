'use client';
import { useSlot } from '../elements';
import * as React from 'react';
import { useT } from '../i18n';
import { safeRedirect } from './redirect';
import { EmailCodeStep } from './EmailCodeStep';
import { FormError } from './FormError';
import { VerifiedNotice } from './VerifiedNotice';

export type VerifyEmailProps = {
  /** Where to send the user after a successful verification - your sign-in page. */
  redirectTo?: string;
  /** Called once the address is verified: on load after a link that worked, or when a code is accepted here. */
  onVerified?: () => void;
  /**
   * @deprecated No longer used: this page sends a code, never another link, so
   * nothing has to land anywhere. Kept so existing usage compiles.
   */
  callbackURL?: string;
};

/**
 * Landing page for the verification link. The server confirms the address (it
 * does NOT sign the user in - verification is login-CSRF-safe), then redirects
 * here, appending `?error=CODE` only on failure. So this reads the outcome from
 * the URL: success shows a confirmation and can redirect to your sign-in page;
 * failure offers a code to type instead. Point `redirectTo` at your sign-in route.
 */
export function VerifyEmail({ redirectTo, onVerified }: VerifyEmailProps) {
  const slot = useSlot();
  const t = useT();
  const [state, setState] = React.useState<'loading' | 'failed' | 'verified' | 'verified-here'>('loading');

  const onSuccess = React.useCallback(() => {
    onVerified?.();
    if (redirectTo) safeRedirect(redirectTo);
  }, [onVerified, redirectTo]);

  React.useEffect(() => {
    const failed = new URLSearchParams(window.location.search).has('error');
    // A host may pass a new callback on every render: keep what a code settled.
    setState((current) => current === 'verified-here' ? current : failed ? 'failed' : 'verified');
    if (!failed) onSuccess();
  }, [onSuccess]);

  if (state === 'loading') {
    return (
      <div className={slot('ba-form')} aria-busy="true">
        <div className={slot('ba-skeleton')} />
      </div>
    );
  }

  if (state === 'verified-here') {
    return <VerifiedNotice testId="verify-success">{t('verifyEmail.success')}</VerifiedNotice>;
  }

  if (state === 'verified') {
    return <p className={slot('ba-muted')} data-testid="verify-success">{t('verifyEmail.success')}</p>;
  }

  // The link was invalid or expired. We don't know the address here (the token
  // was opaque), so the step asks for it.
  return (
    <div className={slot('ba-fields')} data-testid="verify-failed">
      <FormError>{t('verifyEmail.invalidLink')}</FormError>
      <EmailCodeStep onDone={() => { setState('verified-here'); onSuccess(); }} />
      <p className={slot('ba-muted')}>{t('verifyEmail.fromProfile')}</p>
    </div>
  );
}
