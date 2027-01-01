import React from 'react';
import { AuthOwlProvider } from '@authowl/react';
import {
  checkoutRedirect,
  portalRedirect,
  pricingCatalog,
  type PreviewCommerce,
  type PreviewPricing,
} from './preview-billing-fixtures';

export type { PreviewCommerce, PreviewPricing } from './preview-billing-fixtures';

export type PreviewSignInMethod = 'password' | 'email_otp' | 'magic_link' | 'passkey' | 'phone_otp' | 'sso';
/** Whose email the preview session holds: proven (default), not proven yet, or none (a phone user). */
export type PreviewEmail = 'verified' | 'unverified' | 'none';
/** How the password sign-in after an accepted code is refused. */
export type PreviewSignInAfterCode = 'wrong-password' | 'rate-limited';
/**
 * The change of email by code, and what refuses it: nothing (`on`), a wrong second code, a first code out of
 * guesses, a company, a session that is not fresh, or a proof that ran out.
 */
export type PreviewEmailChange = 'on' | 'wrong-code' | 'spent-code' | 'managed' | 'not-fresh' | 'expired';
export type PreviewBilling = 'loading' | 'denied' | 'allowed' | 'subscribed';

const PREVIEW_PK = 'pk_live_11111111-1111-1111-1111-111111111111_abcdefghij0123456789';

const user = {
  id: 'user-preview',
  email: 'mona@cairo-studio.example',
  emailVerified: true,
  name: 'Mona Ali',
  image: null,
  twoFactorEnabled: true,
  createdAt: '2026-07-10T08:00:00.000Z',
  updatedAt: '2026-07-14T08:00:00.000Z',
};

const session = {
  id: 'session-current',
  userId: user.id,
  token: 'preview-current-session-token',
  activeOrganizationId: 'org-cairo',
  expiresAt: '2026-07-21T08:00:00.000Z',
};

const teammate = {
  id: 'member-youssef',
  organizationId: 'org-cairo',
  userId: 'user-youssef',
  role: 'member',
  createdAt: '2026-07-11T08:00:00.000Z',
  user: { id: 'user-youssef', name: 'Youssef Ali', email: 'youssef@cairo-studio.example', image: null },
};

const owner = {
  id: 'member-mona',
  organizationId: 'org-cairo',
  userId: user.id,
  role: 'owner',
  createdAt: '2026-07-10T08:00:00.000Z',
  user: { id: user.id, name: user.name, email: user.email, image: null },
};

const invitation = {
  id: 'invitation-preview',
  organizationId: 'org-cairo',
  email: 'salma@example.test',
  role: 'member',
  status: 'pending',
  inviterId: user.id,
  expiresAt: '2026-07-21T08:00:00.000Z',
  createdAt: '2026-07-14T08:00:00.000Z',
};

const organizations = [
  { id: 'org-cairo', name: 'Cairo Studio', slug: 'cairo-studio', logo: null, metadata: null, createdAt: '2026-07-10T08:00:00.000Z' },
  { id: 'org-alex', name: 'Alexandria Labs', slug: 'alexandria-labs', logo: null, metadata: null, createdAt: '2026-07-12T08:00:00.000Z' },
];

const privacy = {
  notices: [{
    noticeId: '33333333-3333-4333-8333-333333333333',
    noticeVersionId: '44444444-4444-4444-8444-444444444444',
    code: 'service_privacy',
    version: 3,
    title: { en: 'How Cairo Studio uses your data', ar: 'كيفية استخدام استوديو القاهرة لبياناتك' },
    body: {
      en: 'We use account data to provide secure access. Product research is optional and can be withdrawn at any time.',
      ar: 'نستخدم بيانات الحساب لتوفير وصول آمن. أبحاث المنتج اختيارية ويمكن سحب الموافقة في أي وقت.',
    },
    digest: { en: 'a'.repeat(64), ar: 'b'.repeat(64) },
    activityCodes: ['tenant_authentication', 'product_research'],
    purposeCodes: ['product_research'],
    effectiveFrom: '2026-08-27T10:00:00.000Z',
  }],
  consentPurposes: [{
    purposeId: '55555555-5555-4555-8555-555555555555',
    purposeVersionId: '66666666-6666-4666-8666-666666666666',
    code: 'product_research',
    version: 2,
    title: { en: 'Product research', ar: 'أبحاث المنتج' },
    description: {
      en: 'Share pseudonymous usage patterns to improve the product.',
      ar: 'مشاركة أنماط استخدام مستعارة لتحسين المنتج.',
    },
    digest: { en: 'c'.repeat(64), ar: 'd'.repeat(64) },
    activityCodes: ['product_research'],
    dataCategories: ['usage'],
  }],
};

export function createPreviewFetch({
  signedIn, consentRequired, primaryColor, configUnavailable, privacyEnabled,
  passkeyRelyingPartyId, signInMethod, mfaEnrollment, wrongPassword, invalidCode, codePending, billing,
  pricing, checkout, portal, email = 'verified', noPasskeys = false, signInAfterCode, emailChange, badge = false,
}: {
  signedIn: boolean;
  consentRequired: boolean;
  primaryColor: string;
  configUnavailable: boolean;
  privacyEnabled: boolean;
  passkeyRelyingPartyId?: string;
  signInMethod?: PreviewSignInMethod;
  mfaEnrollment: boolean;
  wrongPassword: boolean;
  invalidCode: boolean;
  codePending: boolean;
  billing?: PreviewBilling;
  pricing?: PreviewPricing;
  checkout?: PreviewCommerce;
  portal?: PreviewCommerce;
  email?: PreviewEmail;
  noPasskeys?: boolean;
  signInAfterCode?: PreviewSignInAfterCode;
  badge?: boolean;
  emailChange?: PreviewEmailChange;
}): typeof fetch {
  // A real server's own rule: accepting a code is what turns the address verified.
  let emailVerified = email === 'verified';
  let hasSession = signedIn;
  let address = email === 'none' ? null : user.email;
  const previewUser = () => ({
    ...user,
    email: address,
    ...(email === 'none' ? { phoneNumber: '+201001234567' } : {}),
    emailVerified,
    twoFactorEnabled: !mfaEnrollment,
  });
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const path = url.pathname;
    if (path.endsWith('/public-config')) {
      if (configUnavailable) throw new TypeError('preview public config unavailable');
      return Response.json({
        applicationId: '22222222-2222-4222-8222-222222222222',
        environmentId: '11111111-1111-1111-1111-111111111111',
        environmentType: 'production',
        authBaseUrl:
          'https://auth.preview.test/api/projects/11111111-1111-1111-1111-111111111111/auth',
        branding: { appName: 'Cairo Studio', theme: 'light', primaryColor },
        enabledMethods: signInMethod ? [signInMethod] : ['password', 'magic_link', 'passkey'],
        // WebAuthn validates the relying-party id against the CALLING page, so
        // passkey surfaces hide themselves unless the id covers the host the
        // story renders on - and the preview API lives on `auth.preview.test`,
        // which covers nothing. A story that wants to SHOW a passkey surface
        // names the story's own host here, which is what a correctly configured
        // project looks like. Left unset elsewhere so the default preview keeps
        // demonstrating the honest cross-host behaviour.
        ...(!signInMethod && passkeyRelyingPartyId
          ? {
            authentication: {
              email: { signUp: true, signIn: ['password', 'magic_link'] },
              phone: { signUp: false, signIn: false },
              password: { signUp: true, add: true },
              username: { collectOnSignUp: false, signIn: false },
              passkey: { signIn: true, add: true, relyingPartyId: passkeyRelyingPartyId },
            },
          }
          : {}),
        ...(signInMethod === 'passkey' ? {
          authentication: {
            email: { signUp: false, signIn: [] },
            phone: { signUp: false, signIn: false },
            password: { signUp: false, add: false },
            username: { collectOnSignUp: false, signIn: false },
            passkey: { signIn: true, add: true, relyingPartyId: passkeyRelyingPartyId },
          },
        } : {}),
        socialProviders: signInMethod ? [] : ['google', 'github'],
        socialProviderClientIds: { google: 'preview-google-client-id.apps.googleusercontent.com' },
        requireEmailVerification: true,
        legal: {
          version: consentRequired ? 7 : 1,
          required: consentRequired,
          ...(consentRequired
            ? {
                termsUrl: 'https://authowl.dev/terms',
                privacyUrl: 'https://authowl.dev/privacy',
              }
            : {}),
        },
        twoFactor: !signInMethod,
        mfaRequired: !signInMethod,
        accountDeletion: true,
        organizations: true,
        sso: signInMethod === 'sso',
        jwtIssuer: null,
        turnstileSiteKey: null,
        authTurnstileSiteKey: null,
        locale: 'en',
        badge,
        configVersion: 1,
        ...(privacyEnabled ? { privacy } : {}),
        ...(emailChange ? {
          userModel: { requireEmail: false, firstLastName: false, emailChange: true, emailChangeByCode: true, accountDeletion: true },
        } : {}),
      });
    }
    if (path.endsWith('/privacy/consent-decisions')) {
      return Response.json({
        preferences: [{
          purposeId: privacy.consentPurposes[0]!.purposeId,
          purposeVersionId: privacy.consentPurposes[0]!.purposeVersionId,
          code: privacy.consentPurposes[0]!.code,
          state: 'granted',
          updatedAt: '2026-08-27T10:00:00.000Z',
          decidedAt: '2026-08-27T10:00:00.000Z',
        }],
      });
    }
    if (path.endsWith('/privacy/rights')) {
      return Response.json({
        requests: [{
          id: '77777777-7777-4777-8777-777777777777',
          rightType: 'access',
          state: 'in_progress',
          locale: 'en',
          receivedAt: '2026-08-25T10:00:00.000Z',
          acknowledgedAt: '2026-08-25T11:00:00.000Z',
          fulfilmentDeadline: '2026-09-24T10:00:00.000Z',
          completedAt: null,
        }],
      });
    }
    if (path.endsWith('/two-factor/enable')) {
      return Response.json({
        totpURI: 'otpauth://totp/Cairo%20Studio:mona@example.test?secret=JBSWY3DPEHPK3PXP&issuer=Cairo%20Studio',
        backupCodes: ['preview-0001', 'preview-0002', 'preview-0003', 'preview-0004'],
      });
    }
    if (path.endsWith('/phone-otp/challenge')) {
      return Response.json({ kind: 'akedly_shield_v1_2', connectionId: 'preview-phone', challenge: 'a'.repeat(64), difficulty: 0, challengeToken: 'preview-challenge-token', challengeRequired: false, turnstile: { required: false, siteKey: null } });
    }
    if (path.endsWith('/phone-otp/start')) {
      return Response.json({ status: 'pending' });
    }
    if (path.endsWith('/sign-in/email') && wrongPassword) {
      return Response.json({ code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' }, { status: 401 });
    }
    if (path.endsWith('/sign-in/email') && email === 'unverified') {
      if (!emailVerified) return Response.json({ code: 'EMAIL_NOT_VERIFIED', message: 'Email not verified' }, { status: 403 });
      if (signInAfterCode === 'wrong-password') {
        return Response.json({ code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password' }, { status: 401 });
      }
      if (signInAfterCode === 'rate-limited') {
        return Response.json({ code: 'RATE_LIMITED', message: 'Too many requests', retryAfterSeconds: 120 }, { status: 429 });
      }
      hasSession = true;
      return Response.json({ redirect: false, user: previewUser() });
    }
    if (path.endsWith('/sign-up/email') && email === 'unverified') {
      return Response.json({ sessionCreated: false, user: previewUser() });
    }
    if (emailChange && /\/(?:email-change\/current-code|email-otp\/(?:request-email-change|change-email))$/.test(path)) {
      const refuse = (status: number, code: string) => Response.json({ code, message: 'Refused by the preview' }, { status });
      const body = JSON.parse(String(init?.body ?? '{}')) as { newEmail?: string; otp?: string };
      if (emailChange === 'managed') return refuse(403, 'EMAIL_MANAGED_BY_COMPANY');
      if (emailChange === 'not-fresh') return refuse(403, 'SESSION_NOT_FRESH');
      if (emailChange === 'spent-code' && path.endsWith('/request-email-change')) return refuse(403, 'TOO_MANY_ATTEMPTS');
      if (path.endsWith('/change-email')) {
        if (emailChange === 'wrong-code') return refuse(400, 'INVALID_OTP');
        if (emailChange === 'expired') return refuse(403, 'EMAIL_CHANGE_PROOF_REQUIRED');
        address = body.newEmail!.toLowerCase();
        emailVerified = true;
      }
      return Response.json({ success: true });
    }
    if (path.endsWith('/email-otp/verify-email')) {
      if (invalidCode) return Response.json({ code: 'TOO_MANY_ATTEMPTS', message: 'Too many attempts' }, { status: 403 });
      emailVerified = true;
      return Response.json({ status: true, token: null, user: previewUser() });
    }
    if (/\/(?:verify-totp|verify-otp|sign-in\/email-otp|phone-otp\/verify)$/.test(path)) {
      if (codePending) return new Promise<Response>(() => {});
      if (invalidCode) return Response.json({ code: 'INVALID_CODE' }, { status: 400 });
    }
    if (path.endsWith('/get-session')) {
      return Response.json(hasSession ? { user: previewUser(), session } : null);
    }
    if (billing && (path.endsWith('/billing/entitlements') || path.endsWith('/billing/check'))) {
      if (billing === 'loading') return new Promise<Response>(() => {});
      const subject = { type: 'user', id: user.id };
      if (path.endsWith('/billing/entitlements')) {
        return Response.json({
          status: 'ok',
          subject,
          source: 'snapshot',
          fetchedAt: '2026-07-14T08:00:00.000Z',
          entitlements: billing === 'allowed' || billing === 'subscribed'
            ? [{ feature: 'reports', kind: 'boolean', allowed: true, balance: null }]
            : [],
          subscription: billing === 'subscribed' ? {
            productId: 'growth', status: 'active', currentPeriodEnd: '2026-08-14T08:00:00.000Z', cancelAtPeriodEnd: false,
          } : null,
          canManage: true,
        });
      }
      return Response.json(billing === 'allowed'
        ? {
            feature: 'reports', allowed: true, kind: 'boolean', balance: null,
            reason: null, source: 'snapshot', subject,
          }
        : {
            feature: 'reports', allowed: false, kind: null, balance: null,
            reason: 'not_granted', source: 'snapshot', subject,
          });
    }
    if (pricing && path.endsWith('/billing/products')) {
      if (pricing === 'loading') return new Promise<Response>(() => {});
      if (pricing === 'error') return Response.json({ code: 'PREVIEW_FAILURE' }, { status: 500 });
      return Response.json(pricingCatalog(pricing));
    }
    if (checkout && path.endsWith('/billing/checkout')) {
      if (checkout === 'loading') return new Promise<Response>(() => {});
      if (checkout === 'error') return Response.json({ code: 'PREVIEW_FAILURE' }, { status: 500 });
      return Response.json(checkoutRedirect());
    }
    if (portal && path.endsWith('/billing/portal')) {
      if (portal === 'loading') return new Promise<Response>(() => {});
      if (portal === 'error') return Response.json({ code: 'PREVIEW_FAILURE' }, { status: 500 });
      return Response.json(portalRedirect());
    }
    if (path.endsWith('/organization/list')) return Response.json(organizations);
    if (path.endsWith('/organization/get-full-organization')) {
      const id = url.searchParams.get('organizationId');
      const organization = organizations.find((candidate) => candidate.id === id) ?? organizations[0]!;
      return Response.json({ ...organization, members: [owner, teammate], invitations: [invitation] });
    }
    if (path.endsWith('/organization/list-user-invitations')) {
      return Response.json([{ ...invitation, id: 'invitation-user-preview', organizationName: 'Delta Commerce' }]);
    }
    if (path.endsWith('/list-accounts')) {
      return Response.json([
        { id: 'account-credential', userId: user.id, providerId: 'credential', accountId: user.id, scopes: [], createdAt: '2026-07-10T08:00:00.000Z', updatedAt: '2026-07-10T08:00:00.000Z' },
        { id: 'account-google', userId: user.id, providerId: 'google', accountId: 'google-preview', scopes: ['openid', 'email'], createdAt: '2026-07-10T08:00:00.000Z', updatedAt: '2026-07-10T08:00:00.000Z' },
      ]);
    }
    if (path.endsWith('/list-sessions')) {
      return Response.json([
        { ...session, createdAt: '2026-07-14T08:00:00.000Z', updatedAt: '2026-07-14T12:00:00.000Z', ipAddress: '197.50.1.2', userAgent: 'Chrome on MacBook Pro' },
        { id: 'session-phone', userId: user.id, token: 'preview-phone-session-token', createdAt: '2026-07-12T08:00:00.000Z', updatedAt: '2026-07-13T19:45:00.000Z', expiresAt: '2026-07-20T08:00:00.000Z', ipAddress: '156.200.1.2', userAgent: 'Safari on iPhone' },
      ]);
    }
    if (path.endsWith('/passkey/list-user-passkeys')) {
      if (noPasskeys) return Response.json([]);
      return Response.json([{ id: 'passkey-macbook', name: 'MacBook Touch ID', publicKey: 'cHVibGljLWtleS1tYXRlcmlhbA==', userId: user.id, credentialID: 'Y3JlZGVudGlhbC0xMjM', counter: 4, deviceType: 'multiDevice', backedUp: true, transports: 'internal', createdAt: '2026-07-11T08:00:00.000Z' }]);
    }
    return Response.json({ status: true, success: true });
  };
}

export function PreviewAuth({ locale, dark, signedIn = true, consentRequired = false, primaryColor = '#F5B84C', configUnavailable = false, privacyEnabled = false, passkeyRelyingPartyId, signInMethod, mfaEnrollment = false, wrongPassword = false, invalidCode = false, codePending = false, billing, pricing, checkout, portal, email = 'verified', noPasskeys = false, signInAfterCode, emailChange, badge = false, mobileSheet = false, children }: { locale: 'en' | 'ar'; dark: boolean; signedIn?: boolean; consentRequired?: boolean; primaryColor?: string; configUnavailable?: boolean; privacyEnabled?: boolean; passkeyRelyingPartyId?: string; signInMethod?: PreviewSignInMethod; mfaEnrollment?: boolean; wrongPassword?: boolean; invalidCode?: boolean; codePending?: boolean; billing?: PreviewBilling; pricing?: PreviewPricing; checkout?: PreviewCommerce; portal?: PreviewCommerce; email?: PreviewEmail; noPasskeys?: boolean; signInAfterCode?: PreviewSignInAfterCode; emailChange?: PreviewEmailChange; badge?: boolean; mobileSheet?: boolean; children: React.ReactNode }) {
  const previewFetch = React.useMemo(
    () => createPreviewFetch({
      signedIn, consentRequired, primaryColor, configUnavailable, privacyEnabled,
      passkeyRelyingPartyId, signInMethod, mfaEnrollment, wrongPassword, invalidCode, codePending, billing,
      pricing, checkout, portal, email, noPasskeys, signInAfterCode, emailChange, badge,
    }),
    [badge, billing, checkout, codePending, configUnavailable, consentRequired, email, emailChange, invalidCode, mfaEnrollment, noPasskeys, signInAfterCode, passkeyRelyingPartyId, portal, pricing, primaryColor, privacyEnabled, signedIn, signInMethod, wrongPassword],
  );
  return (
    <AuthOwlProvider
      publishableKey={signInMethod ? PREVIEW_PK.replace('abcdefghij0123456789', `preview${signInMethod.replaceAll('_', '')}0123456789`) : mfaEnrollment ? PREVIEW_PK.replace('abcdefghij0123456789', 'previewMfaEnrollment0123456789') : PREVIEW_PK}
      apiUrl="https://auth.preview.test"
      fetch={previewFetch}
      locale={locale}
      appearance={{ theme: dark ? 'dark' : 'light', primaryColor, layout: { mobileSheet } }}
    >
      {children}
    </AuthOwlProvider>
  );
}
