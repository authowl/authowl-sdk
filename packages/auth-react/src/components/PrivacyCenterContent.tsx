'use client';
import { useSlot } from '../elements';


import * as React from 'react';
import { offeredRightTypes } from '@authowl/core';
import type {
  PrivacyConsentPreference,
  PrivacyRightState,
  PrivacyRightType,
} from '@authowl/core';
import { useAuthClient, usePublicConfig, useUser } from '../hooks';
import { useLocale, useServerError, useTWith } from '../i18n';
import { privacyCatalogs, type PrivacyMessageKey } from '@authowl/core/i18n/privacy';
import { Busy } from './Spinner';
import { FormError } from './FormError';
import type { PrivacyCenterProps } from './PrivacyCenter';

const RIGHT_KEYS: Record<PrivacyRightType, PrivacyMessageKey> = {
  access: 'privacy.right.access',
  correction: 'privacy.right.correction',
  portability: 'privacy.right.portability',
  erasure: 'privacy.right.erasure',
  restriction: 'privacy.right.restriction',
  objection: 'privacy.right.objection',
  consent_withdrawal: 'privacy.right.consentWithdrawal',
};

const STATE_KEYS: Record<PrivacyRightState, PrivacyMessageKey> = {
  received: 'privacy.state.received',
  identity_pending: 'privacy.state.identityPending',
  in_progress: 'privacy.state.inProgress',
  restricted: 'privacy.state.restricted',
  completed: 'privacy.state.completed',
  denied: 'privacy.state.denied',
  withdrawn: 'privacy.state.withdrawn',
};

export type PrivacyCenterContentProps = PrivacyCenterProps;

export function PrivacyCenterContent({ className, title }: PrivacyCenterContentProps = {}) {
  const slot = useSlot();
  const t = useTWith(privacyCatalogs);
  const locale = useLocale();
  const toServerError = useServerError();
  const client = useAuthClient();
  const { config } = usePublicConfig();
  const { isLoaded, isSignedIn, user } = useUser();
  const [preferences, setPreferences] = React.useState<PrivacyConsentPreference[]>([]);
  const [requests, setRequests] = React.useState<Awaited<ReturnType<typeof loadPrivacy>>['requests']>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [pendingPurpose, setPendingPurpose] = React.useState<string | null>(null);
  const [pendingRight, setPendingRight] = React.useState<PrivacyRightType | null>(null);
  const refresh = React.useCallback(async () => {
    if (!isSignedIn) return;
    setLoading(true);
    setError(null);
    const result = await loadPrivacy(client);
    if (result.error) setError(toServerError(result.error, t('privacy.error.load')));
    else {
      setPreferences(result.preferences);
      setRequests(result.requests);
    }
    setLoading(false);
  }, [client, isSignedIn, t, toServerError]);

  React.useEffect(() => {
    if (isLoaded && isSignedIn) void refresh();
    else if (isLoaded) setLoading(false);
  }, [isLoaded, isSignedIn, refresh, user?.id]);

  if (!isLoaded || loading) {
    return (
      <section className={slot(classes('ba-profile-section ba-privacy-center', className))} aria-busy="true">
        <div className={slot('ba-skeleton')} /><div className={slot('ba-skeleton')} /><div className={slot('ba-skeleton')} />
      </section>
    );
  }
  if (!isSignedIn) return <p className={slot('ba-muted')}>{t('privacy.signedOut')}</p>;

  const privacy = config?.privacy;
  const offeredRights = offeredRightTypes(privacy?.availableRightTypes);

  const preferenceByCode = new Map(preferences.map((item) => [item.code, item]));

  async function updateConsent(purposeCode: string, granted: boolean) {
    const purpose = privacy?.consentPurposes.find((item) => item.code === purposeCode);
    const notice = privacy?.notices.find((item) => item.purposeCodes.includes(purposeCode));
    if (!purpose || !notice) {
      setError(t('privacy.error.unavailable'));
      return;
    }
    setPendingPurpose(purposeCode);
    setError(null);
    const result = await client.privacy.recordConsent({
      purposeCode,
      purposeVersionId: purpose.purposeVersionId,
      noticeVersionId: notice.noticeVersionId,
      decision: granted ? 'granted' : 'withdrawn',
      locale,
    });
    if (result.error) setError(toServerError(result.error, t('privacy.error.save')));
    else await refresh();
    setPendingPurpose(null);
  }

  async function createRequest(rightType: PrivacyRightType) {
    setPendingRight(rightType);
    setError(null);
    const result = await client.privacy.createRightsRequest({ rightType, locale });
    if (result.error) setError(toServerError(result.error, t('privacy.error.request')));
    else await refresh();
    setPendingRight(null);
  }

  return (
    <section className={slot(classes('ba-profile-section ba-privacy-center', className))} aria-labelledby={title === null ? undefined : "ba-privacy-title"}>
      {title !== null && <header className={slot('ba-profile-section-header ba-privacy-center-header')}>
        <p className={slot('ba-eyebrow')}>{t('privacy.dataUse')}</p>
        <h2 className={slot('ba-title')} id="ba-privacy-title">{title ?? t('privacy.title')}</h2>
        <p className={slot('ba-muted')}>{t('privacy.description')}</p>
      </header>}
      <FormError>{error}</FormError>

      <div className={slot('ba-privacy-center-block')}>
        <div className={slot('ba-privacy-center-block-heading')}>
          <h3>{t('privacy.choices.title')}</h3>
          <p>{t('privacy.choices.description')}</p>
        </div>
        {(privacy?.consentPurposes.length ?? 0) === 0 ? (
          <p className={slot('ba-privacy-empty')}>{t('privacy.choices.empty')}</p>
        ) : (
          <div className={slot('ba-privacy-center-choices')}>
            {privacy!.consentPurposes.map((purpose) => {
              const granted = preferenceByCode.get(purpose.code)?.state === 'granted';
              const pending = pendingPurpose === purpose.code;
              return (
                <div className={slot('ba-privacy-center-choice')} key={purpose.purposeVersionId}>
                  <span>
                    <strong>{purpose.title[locale]}</strong>
                    <small>{purpose.description[locale]}</small>
                  </span>
                  <button
                    type="button"
                    className={slot('ba-privacy-toggle')}
                    role="switch"
                    aria-checked={granted}
                    aria-label={purpose.title[locale]}
                    disabled={pending}
                    onClick={() => void updateConsent(purpose.code, !granted)}
                  >
                    <span aria-hidden="true" />
                    <b>{pending ? t('common.working') : granted ? t('privacy.on') : t('privacy.off')}</b>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className={slot('ba-privacy-center-block')}>
        <div className={slot('ba-privacy-center-block-heading')}>
          <h3>{t('privacy.rights.title')}</h3>
          <p>{t('privacy.rights.description')}</p>
        </div>
        {offeredRights.length === 0 ? (
          <p className={slot('ba-privacy-empty')}>{t('privacy.rights.unavailable')}</p>
        ) : (
          <div className={slot('ba-privacy-right-grid')}>
            {offeredRights.map((right) => (
              <button
                type="button"
                className={slot(right === 'erasure' ? 'ba-privacy-right ba-privacy-right-danger' : 'ba-privacy-right')}
                key={right}
                disabled={pendingRight !== null}
                onClick={() => void createRequest(right)}
              >
                <Busy busy={pendingRight === right} label={t('common.working')}>{t(RIGHT_KEYS[right])}</Busy>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className={slot('ba-privacy-center-block')}>
        <div className={slot('ba-privacy-center-block-heading')}>
          <h3>{t('privacy.requests.title')}</h3>
          <p>{t('privacy.requests.description')}</p>
        </div>
        {requests.length === 0 ? (
          <p className={slot('ba-privacy-empty')}>{t('privacy.requests.empty')}</p>
        ) : (
          <ol className={slot('ba-privacy-request-list')}>
            {requests.map((request) => (
              <li key={request.id}>
                <span><strong>{t(RIGHT_KEYS[request.rightType])}</strong><small>{formatRequestDate(request.receivedAt, locale)}</small></span>
                <b data-state={request.state}>{t(STATE_KEYS[request.state])}</b>
              </li>
            ))}
          </ol>
        )}
      </div>

      {(privacy?.notices.length ?? 0) > 0 && (
        <div className={slot('ba-privacy-center-block')}>
          <div className={slot('ba-privacy-center-block-heading')}>
            <h3>{t('privacy.notices.title')}</h3>
            <p>{t('privacy.notices.description')}</p>
          </div>
          <div className={slot('ba-privacy-notices')}>
            {privacy!.notices.map((notice) => (
              <details className={slot('ba-privacy-notice')} key={notice.noticeVersionId}>
                <summary>{notice.title[locale]}</summary>
                <p>{notice.body[locale]}</p>
              </details>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

async function loadPrivacy(client: ReturnType<typeof useAuthClient>) {
  const [consent, rights] = await Promise.all([
    client.privacy.listConsentPreferences({ retry: 2 }),
    client.privacy.listRightsRequests({ retry: 2 }),
  ]);
  return {
    preferences: consent.data?.preferences ?? [],
    requests: rights.data?.requests ?? [],
    error: consent.error ?? rights.error,
  };
}

/** In the end user's own zone: requests load after mount, so this runs in the browser. */
function formatRequestDate(date: Date, locale: 'en' | 'ar'): string {
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-EG', { dateStyle: 'medium' }).format(date);
}

function classes(...values: Array<string | undefined>): string {
  return values.filter(Boolean).join(' ');
}
