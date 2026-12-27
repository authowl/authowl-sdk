'use client';
import type { LastUsedSignInMethod, ShownPrivacyNotices } from '@authowl/core';
import { useSubmitAction } from './use-submit-action';
import { useAuthCardPending } from './AuthCardLock';
import { useSlot } from '../elements';
import * as React from 'react';
import { usePublicConfig, useSignIn } from '../hooks';
import { useSignInMethodRecorder, useLastUsedSignInMethod } from '../last-used-method';
import { useServerError, useT } from '../i18n';
import { ProviderIcon } from './social-icons';
import { Busy } from './Spinner';
import { FormError } from './FormError';

// Without it a new user is refused with the reason; a returning one signs in as before.
const ProviderNotice = React.lazy(() => import('./ProviderNotice').catch(() => ({ default: () => null })));

const LABELS: Record<string, string> = {
  google: 'Google',
  github: 'GitHub',
  gitlab: 'GitLab',
  apple: 'Apple',
  facebook: 'Facebook',
  microsoft: 'Microsoft',
  discord: 'Discord',
  twitter: 'X',
  spotify: 'Spotify',
  twitch: 'Twitch',
};

function label(id: string): string {
  return LABELS[id] ?? id.charAt(0).toUpperCase() + id.slice(1);
}

export type SocialButtonsProps = {
  providers: string[];
  /** Where to send the browser after the OAuth round-trip. */
  callbackURL?: string;
  /** Reuse the enclosing form's hint; omitted for standalone storage lookup. */
  lastUsed?: LastUsedSignInMethod | null;
  /** Registration copy without sign-in history hints. */
  signUp?: boolean;
  /** @internal Set by a form with a company sign-in: that sign-in reads here which privacy notices this showed. */
  shownForCompany?: React.RefObject<ShownPrivacyNotices | undefined>;
};

/**
 * Renders one "Continue with <provider>" button per configured social provider.
 * A social sign-in also creates the account on first use, so this is shared by
 * both <SignIn/> and <SignUp/>.
 */
export function SocialButtons({ providers, callbackURL, lastUsed: hint, signUp = false, shownForCompany }: SocialButtonsProps) {
  const slot = useSlot();
  const t = useT();
  const toServerError = useServerError();
  const { signInSocial } = useSignIn();
  const ownShown = React.useRef<ShownPrivacyNotices | undefined>(undefined);
  const shown = shownForCompany ?? ownShown;
  const { config } = usePublicConfig();
  const notice = !signUp && config?.privacy?.notices.length
    ? <React.Suspense fallback={null}><ProviderNotice shown={shown} /></React.Suspense>
    : null;
  const storedHint = useLastUsedSignInMethod(!signUp && hint === undefined);
  const hintId = React.useId();
  const lastUsed = hint === undefined ? storedHint : hint;
  const recordSignInMethod = useSignInMethodRecorder();
  const [activeProvider, setActiveProvider] = React.useState<string | null>(null);
  const { pending, error, setError, run } = useSubmitAction();

  const locked = useAuthCardPending(pending);

  // useSubmitAction resets pending on a persisted pageshow. Clear the provider
  // alongside it, including after a failed redirect start.
  React.useEffect(() => {
    if (!pending) setActiveProvider(null);
  }, [pending]);

  // A social or company sign-in is a NAVIGATION, so its failure cannot come back
  // as a return value - it arrives as a code in the URL of the page the flow was
  // told to fail to. Read it once, then take it out of the URL so a refresh does
  // not resurrect it. Anyone can write that URL, so only our own text for a code
  // we know is ever shown.
  React.useEffect(() => {
    const url = new URL(window.location.href);
    // Namespaced, and only ours. A bare `error` belongs to the tenant's app as
    // much as to us, and deleting theirs - or rendering a sign-in failure for an
    // unrelated one - is not ours to do.
    const code = url.searchParams.get('authowl_error');
    if (code === null) return;
    url.searchParams.delete('authowl_error');
    window.history.replaceState(window.history.state, '', url.toString());
    // Our server's codes are upper case, but for the start's `rate_limited`. Any
    // other lower case is the provider's: its `invalid_code` is not the code a
    // person typed.
    const known = code === 'rate_limited' ? 'RATE_LIMITED' : /^[A-Z_]+$/.test(code) ? code : undefined;
    setError(toServerError({ code: known }, t('signIn.error.failed')));
  }, [t, toServerError, setError]);

  // A company sign-in fails to this page too, also where no provider is on.
  if (providers.length === 0) return <>{shownForCompany && notice}<FormError>{error}</FormError></>;

  return <>
    {notice}
    <div className={slot('ba-social')} style={{ '--ao-social-columns': Math.min(providers.length, 3) } as React.CSSProperties}>
      {providers.map((provider) => {
        const busy = pending && activeProvider === provider;
        const used = !signUp && lastUsed === `social:${provider}`;
        const descriptionId = `${hintId}-${provider}`;
        return (
          <button
            key={provider}
            type="button"
            aria-label={busy ? t('social.redirecting') : t(signUp ? 'social.signUpWith' : 'social.continueWith', { provider: label(provider) })}
            aria-describedby={used ? descriptionId : undefined}
            className={slot('ba-social-button')}
            disabled={locked}
            aria-busy={busy || undefined}
            onClick={() => {
              if (locked) return;
              setActiveProvider(provider);
              // OAuth leaves the application; return here to redeem the handoff.
              // Legacy transports can return an error instead of navigating.
              void run(() => signInSocial({
                provider,
                callbackURL: callbackURL ?? window.location.href,
                errorCallbackURL: window.location.href,
                privacyEvidence: shown.current,
              }), {
                failure: t('social.error.startFailed'),
                // Park only after redirect start succeeds. Promotion waits for a
                // session on return, so abandoned consent never teaches the hint.
                onSuccess: () => recordSignInMethod(`social:${provider}`, true),
                keepPendingOnSuccess: true,
              });
            }}
          >
            <Busy busy={busy} label={t('social.redirecting')}>
              <ProviderIcon provider={provider} />
              {label(provider)}
            </Busy>
            {used && <span id={descriptionId} className={slot('ba-last-used')}>{t('signIn.lastUsed')}</span>}
          </button>
        );
      })}
      <FormError>{error}</FormError>
    </div>
  </>;
}
