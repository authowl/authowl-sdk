'use client';
import { ProfileSectionDisclosure } from './ProfileSectionShell';
import { useSlot } from '../../elements';
import * as React from 'react';
import { useAccount, useUser } from '../../hooks';
import { Bidi, useT } from '../../i18n';
import { needsEmailVerification } from '../auth-state';
import { EmailCodeStep } from '../EmailCodeStep';
import { VerifiedNotice } from '../VerifiedNotice';
import { useSubmitAction } from '../use-submit-action';
import { Busy } from '../Spinner';
import { FormError } from '../FormError';

export function EmailSection({ allowChange }: { allowChange: boolean }) {
  const slot = useSlot();
  const t = useT();
  const { user } = useUser();
  // The address verified in this row, so the row still says so once the session
  // store has caught up and the step is gone.
  const [verifiedHere, setVerifiedHere] = React.useState<string>();
  const email = user?.email;
  const unverified = needsEmailVerification(user);
  let body: React.ReactNode = email && allowChange && <EmailSectionContent email={email} />;
  if (email && unverified) {
    body = <EmailCodeStep key={email} email={email} onDone={() => setVerifiedHere(email)} />;
  } else if (email && email === verifiedHere) {
    body = <div className={slot('ba-fields')}><VerifiedNotice />{body}</div>;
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
      action={t(unverified ? 'verifyCode.title' : 'userProfile.edit')}
    >
      {body}
    </ProfileSectionDisclosure>
  );
}

function EmailSectionContent({ email }: { email: string }) {
  const slot = useSlot();
  const t = useT();
  const account = useAccount();
  const { pending, error, run } = useSubmitAction();
  const [newEmail, setNewEmail] = React.useState('');
  const [sent, setSent] = React.useState(false);

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSent(false);
    void run(
      () => account.changeEmail({
        newEmail: newEmail.trim(),
        callbackURL: typeof window === 'undefined' ? undefined : window.location.href,
      }),
      {
        failure: t('userProfile.email.error'),
        onSuccess: () => {
          setSent(true);
          setNewEmail('');
        },
      },
    );
  };

  return (
    <>
      <p className={slot('ba-muted')}>{t('userProfile.email.description')}</p>
      <p className={slot('ba-profile-current')}>
        <span>{t('userProfile.email.current')}</span>
        <strong><Bidi>{email}</Bidi></strong>
      </p>
      <form method="post" className={slot('ba-fields')} onSubmit={submit}>
        <label className={slot('ba-label')}>
          {t('userProfile.email.newLabel')}
          <input
            className={slot('ba-input')}
            type="email"
            value={newEmail}
            onChange={(event) => setNewEmail(event.target.value)}
            autoComplete="email"
            required
          />
        </label>
        <FormError>{error}</FormError>
        {sent && <p className={slot('ba-success')} role="status">{t('userProfile.email.sent')}</p>}
        <button
          className={slot('ba-button ba-profile-submit')}
          type="submit"
          disabled={pending || !newEmail.trim()}
          aria-busy={pending || undefined}
        >
          <Busy busy={pending} label={t('common.sending')}>{t('userProfile.email.submit')}</Busy>
        </button>
      </form>
    </>
  );
}
