'use client';
import * as React from 'react';
import { useSlot } from '../elements';
import { useUser } from '../hooks';
import { useT } from '../i18n';
import { needsEmailVerification } from './auth-state';
import { EmailCodeStep } from './EmailCodeStep';
import { VerifiedNotice } from './VerifiedNotice';

/**
 * A passkey control the server refuses until the email is verified: the code
 * step takes its place until then. The session store learns of the verification,
 * so the control comes back without a reload. A user with no email is not held.
 */
export function VerifiedEmailOnly({ children }: { children: React.ReactNode }) {
  const slot = useSlot();
  const t = useT();
  const { user } = useUser();
  const [justVerified, setJustVerified] = React.useState(false);
  return needsEmailVerification(user) ? (
    <>
      <p className={slot('ba-muted')}>{t('verifyCode.passkey')}</p>
      <EmailCodeStep key={user.email} email={user.email} onDone={() => setJustVerified(true)} />
    </>
  ) : (
    <>
      {justVerified && <VerifiedNotice />}
      {children}
    </>
  );
}
