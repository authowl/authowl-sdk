'use client';
import * as React from 'react';
import { useSlot } from '../elements';
import { usePublicConfig } from '../hooks';
import { MfaEnrollmentStep, useConfirmedMfaPending } from './mfa-enrollment-step';
import { PublicConfigError } from './PublicConfigError';

/**
 * What <SignIn/> and <SignUp/> show before any step of their own: the config is
 * loading, it failed, or this session is held at required two-factor enrolment.
 *
 * The hold is the OTHER way a password sign-in can succeed without producing a
 * usable session. A held session reads as signed OUT, so <SignedOut> keeps the
 * card mounted, and without this the form would come back on top of a sign-in
 * that WORKED. Enrolling here means turning the dashboard toggle on cannot brick
 * an app that has not adopted <MFARequiredGate/>.
 *
 * `signedIn` says the card itself signed this user in after a code. Until then
 * an unknown answer must show the form: a stale flag may never replace the only
 * way to authenticate. See useConfirmedMfaPending.
 */
export function useCardGate(signedIn: boolean, badge: { showBadge?: boolean; showBranding?: boolean }) {
  const slot = useSlot();
  const { isLoading, isError } = usePublicConfig();
  const mfa = useConfirmedMfaPending(signedIn ? 'pending' : 'clear');
  const step = isLoading ? 'loading' : isError ? 'error'
    : mfa === 'confirming' ? 'mfa-confirming' : mfa === 'pending' ? 'mfa-enrolment' : null;
  const skeleton = <div className={slot('ba-skeleton')} />;
  return {
    /** The gate's step name, or null once the card's own steps may show. */
    step,
    /** Whether there is something to move focus to. */
    settled: !step || step === 'mfa-enrolment',
    body: isLoading ? <>{skeleton}{skeleton}</>
      : isError ? <PublicConfigError {...badge} />
      : mfa === 'pending' ? <MfaEnrollmentStep />
      : skeleton,
  };
}
