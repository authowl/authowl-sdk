'use client';
import * as React from 'react';
import type { ShownPrivacyNotices } from '@authowl/core';
import { usePublicConfig } from '../hooks';
import { useSlot } from '../elements';
import { useLocale, useT } from '../i18n';

/**
 * The project's privacy notices, on one line beside the provider and company buttons.
 *
 * Such a sign-in creates a new user with no page of the app in between, so the notice has to be here. `shown` is what
 * the sign-in then tells the server; it is empty until this is on the page.
 */
export default function ProviderNotice({ shown }: { shown: React.RefObject<ShownPrivacyNotices | undefined> }) {
  const slot = useSlot();
  const t = useT();
  const locale = useLocale();
  const { config } = usePublicConfig();
  const notices = config?.privacy?.notices;
  React.useEffect(() => {
    if (!notices?.length) return;
    shown.current = { locale, noticeVersionIds: notices.map((notice) => notice.noticeVersionId) };
    return () => {
      shown.current = undefined;
    };
  }, [locale, notices, shown]);
  if (!notices?.length) return null;
  return (
    <details className={slot('ba-privacy-notice')}>
      <summary>{t('privacy.signup.description')}</summary>
      {notices.map((notice) => (
        <React.Fragment key={notice.noticeVersionId}>
          <h3>{notice.title[locale]}</h3>
          <p>{notice.body[locale]}</p>
        </React.Fragment>
      ))}
    </details>
  );
}
