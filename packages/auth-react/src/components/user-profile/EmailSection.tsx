'use client';
import { ProfileSectionDisclosure } from './ProfileSectionShell';
import { useSlot } from '../../elements';
import * as React from 'react';
import { useUser } from '../../hooks';
import { Bidi, useT } from '../../i18n';
import { needsEmailVerification } from '../auth-state';
import { EmailCodeStep } from '../EmailCodeStep';
import { VerifiedNotice } from '../VerifiedNotice';
import { CodeInput } from '../CodeInput';
import { FormError } from '../FormError';
import { MFAChallenge } from '../MFAChallenge';
import { useStepUpAction } from '../use-step-up-action';
import type * as ChangeEmailModule from './ChangeEmail';

/**
 * What the form needs and the first load already has. The form gets these as
 * props: if it imported them, the bundler would move them to a file of their own,
 * and the first load of every sign-in page would grow.
 */
const FIRST_LOAD = { CodeInput, MFAChallenge, VerifiedNotice, useStepUpAction };
export type FirstLoad = typeof FIRST_LOAD;

/** Load the form that changes the email on demand: most visits to the profile never open it. */
function ChangeEmailOnDemand(props: ChangeEmailModule.ChangeEmailProps) {
  const slot = useSlot();
  const t = useT();
  const [loaded, setLoaded] = React.useState<typeof ChangeEmailModule | null>();
  React.useEffect(() => {
    // Opening the row again tries a failed load again.
    void import('./ChangeEmail').then(setLoaded, () => setLoaded(null));
  }, []);
  if (loaded) return <loaded.ChangeEmail {...FIRST_LOAD} {...props} />;
  return loaded === null
    ? <FormError>{t('common.error.tryAgain')}</FormError>
    : <div className={slot('ba-skeleton')} aria-busy="true" />;
}

export function EmailSection({ allowChange, byCode }: { allowChange: boolean; byCode: boolean }) {
  const slot = useSlot();
  const t = useT();
  const { user } = useUser();
  // The address verified in this row, so the row still says so once the session
  // store has caught up and the step is gone.
  const [verifiedHere, setVerifiedHere] = React.useState<string>();
  const email = user?.email;
  const unverified = needsEmailVerification(user);
  const verified = email && email === verifiedHere;
  const changes = allowChange && (byCode || email);
  let body: React.ReactNode = null;
  if (email && unverified) {
    body = <EmailCodeStep key={email} email={email} onDone={() => setVerifiedHere(email)} />;
  } else if (verified || changes) {
    // One place in the tree with or without the notice, so the form outlives the change it makes.
    body = (
      <div className={verified ? slot('ba-fields') : undefined}>
        {verified && <VerifiedNotice />}
        {changes && <ChangeEmailOnDemand email={email} byCode={byCode} />}
      </div>
    );
  }
  return (
    <ProfileSectionDisclosure
      section="email"
      title={t('userProfile.email.title')}
      meta={!email ? t('userProfile.email.unavailable') : (
        <>
          <Bidi>{email}</Bidi>
          {unverified
            ? <span data-testid="email-unverified"> · {t('verifyCode.unverified')}</span>
            : !allowChange && <span data-testid="email-change-disabled"> · {t('userProfile.email.changeDisabled')}</span>}
        </>
      )}
      action={t(unverified ? 'verifyCode.title' : email ? 'userProfile.edit' : 'emailChange.add')}
    >
      {body}
    </ProfileSectionDisclosure>
  );
}
