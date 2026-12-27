/**
 * Localized user-facing strings, as a SEPARATE entry point.
 *
 * These live in core rather than in `@authowl/react` because every UI the SDK
 * ships must show the same wording: the React components, the React Native
 * components, and anything a consumer builds on the headless clients. Keeping
 * one catalog is a hard rule - duplicating strings per platform is how an
 * Arabic translation silently stops matching between web and mobile.
 *
 * They are NOT re-exported from `@authowl/core`'s main entry. The two catalogs
 * are tens of kilobytes of text, and the framework-neutral client has a bundle
 * budget it must not spend on strings a headless consumer never renders. A
 * separate entry keeps that payload opt-in:
 *
 *     import { formatMessage } from '@authowl/core/i18n';
 *
 * `@authowl/react` starts from `./i18n/base` instead, and loads the texts of the
 * organization and privacy screens with those screens. Here they are one again.
 */

import type { Locale } from './i18n';
import { catalogs as base, fillMessage, type MessageKey as BaseMessageKey, type MessageParams } from './i18n/catalog';
import { organizationCatalogs, type OrganizationMessageKey } from './i18n/organization';
import { privacyCatalogs, type PrivacyMessageKey } from './i18n/privacy';

export type MessageKey = BaseMessageKey | OrganizationMessageKey | PrivacyMessageKey;
export type MessageCatalog = Record<MessageKey, string>;

export const catalogs: Record<Locale, MessageCatalog> = {
  en: { ...base.en, ...organizationCatalogs.en, ...privacyCatalogs.en },
  ar: { ...base.ar, ...organizationCatalogs.ar, ...privacyCatalogs.ar },
};

/** The text of `key` in the locale, with its `{param}` places filled. An unknown param stays as it is. */
export function formatMessage(locale: Locale, key: MessageKey, params?: MessageParams): string {
  return fillMessage(catalogs[locale][key], params);
}

export {
  formatRetryDuration,
  resolveServerError,
  serverErrorMessage,
  type MessageParams,
  type ServerErrorInput,
} from './i18n/catalog';
export { LOCALES, directionFor, isLocale, type Locale } from './i18n';
