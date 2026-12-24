// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { catalogs, type MessageKey } from '@authowl/core/i18n';
import { AuthOwlProvider } from '../provider';
import { makePublicConfig } from '../test-fixtures';
import { CreateOrganization } from './CreateOrganization';
import { PasskeyButton } from './PasskeyButton';
import { PhoneOTP } from './PhoneOTP';
import { SignIn } from './SignIn';
import { SignUp } from './SignUp';
import { VerificationPending } from './VerificationPending';

/**
 * AO-431. A server answer that only repeats its HTTP status ("Unauthorized") is
 * not copy for a user. Core knew it by the response's status text, which HTTP/2
 * does not have, so the English phrase was shown, in Arabic too. These run the
 * REAL provider, client and catalogs on a fake network, so both the reading of
 * the response and the display policy are the shipped ones.
 */

type Locale = 'en' | 'ar';
type Answer = { status: number; statusText: string; body: Record<string, unknown> };

const PROJECT = '11111111-1111-1111-1111-111111111111';
const WIDGET_ORIGIN = 'https://auth.akedly.io';
/** Not a credential: a marker built at run time. */
const typedSecret = ['typed', 'only', 'in', 'memory', '42'].join('-');

let signedIn: boolean;
/** What the server answers on the refused path; null answers normally. */
let refusal: { path: string; answer: Answer } | null;
/** The refused request was answered. */
let answered: boolean;
let project = 0;

const user = {
  id: 'user-1', email: 'mona@example.test', emailVerified: true, name: 'Mona', image: null,
  twoFactorEnabled: false, createdAt: '2026-07-10T08:00:00.000Z', updatedAt: '2026-07-10T08:00:00.000Z',
};
const config = makePublicConfig({
  environmentId: PROJECT,
  authBaseUrl: `https://auth.preview.test/api/projects/${PROJECT}/auth`,
  enabledMethods: ['password', 'passkey', 'phone_otp'],
  authentication: {
    email: { signUp: true, signIn: ['password'] },
    phone: { signUp: true, signIn: true },
    password: { signUp: true, add: true, minLength: 8, maxLength: 128 },
    passkey: { signIn: true, add: true, relyingPartyId: 'localhost' },
    username: { collectOnSignUp: false, signIn: false },
  },
  organizations: true,
});

const fakeFetch: typeof fetch = async (input) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const path = url.pathname.replace(/^.*\/auth(?=\/)/, '');
  if (refusal?.path === path) {
    answered = true;
    const { status, statusText, body } = refusal.answer;
    return Response.json(body, { status, statusText });
  }
  if (path.endsWith('/public-config')) return Response.json(config);
  if (path === '/get-session') {
    return Response.json(signedIn
      ? { user, session: { id: 'session-1', userId: user.id, expiresAt: '2099-01-01T00:00:00.000Z' } }
      : null);
  }
  if (path === '/phone-otp/challenge') {
    return Response.json({ kind: 'akedly_widget_v2', connectionId: 'connection-1', passkeys: false });
  }
  if (path === '/phone-otp/start') {
    return Response.json({
      status: 'hosted',
      attemptId: 'attempt-1',
      iframeUrl: `${WIDGET_ORIGIN}/auth?attemptId=attempt-1`,
      attemptToken: 't'.repeat(32),
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
      passkeys: false,
    });
  }
  return Response.json({ status: true, success: true });
};

function mount(children: React.ReactNode, locale: Locale) {
  render(
    <AuthOwlProvider
      publishableKey={`pk_live_${PROJECT}_barestatus${String(project).padStart(10, '0')}`}
      apiUrl="https://auth.preview.test"
      fetch={fakeFetch}
      locale={locale}
    >
      {children}
    </AuthOwlProvider>,
  );
}
const text = (key: MessageKey, locale: Locale) => catalogs[locale][key];
async function type(label: MessageKey, value: string, locale: Locale) {
  fireEvent.change(
    await screen.findByLabelText(text(label, locale), { selector: 'input' }),
    { target: { value } },
  );
}
async function press(key: MessageKey, locale: Locale) {
  const control = await screen.findByRole<HTMLButtonElement>('button', { name: text(key, locale) });
  await waitFor(() => expect(control.disabled).toBe(false));
  fireEvent.click(control);
}

beforeEach(() => {
  project += 1;
  signedIn = false;
  refusal = null;
  answered = false;
  localStorage.clear();
  sessionStorage.clear();
  Object.defineProperty(window, 'PublicKeyCredential', { value: class {}, configurable: true });
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window as unknown as Record<string, unknown>, 'PublicKeyCredential');
});

const surfaces: Array<{
  surface: string;
  path: string;
  shows: MessageKey;
  submit: (locale: Locale, refuse: () => void) => Promise<void>;
}> = [
  {
    surface: 'password sign-in',
    path: '/sign-in/email',
    shows: 'signIn.error.failed',
    submit: async (locale, refuse) => {
      refuse();
      mount(<SignIn />, locale);
      await type('common.emailLabel', user.email, locale);
      await type('common.passwordLabel', typedSecret, locale);
      await press('signIn.submit', locale);
    },
  },
  {
    surface: 'sign-up',
    path: '/sign-up/email',
    shows: 'signUp.error.failed',
    submit: async (locale, refuse) => {
      refuse();
      mount(<SignUp />, locale);
      await type('common.emailLabel', user.email, locale);
      await type('common.passwordLabel', typedSecret, locale);
      await press('signUp.submit', locale);
    },
  },
  {
    surface: 'passkey sign-in',
    path: '/passkey/generate-authenticate-options',
    shows: 'passkey.error.signInFailed',
    submit: async (locale, refuse) => {
      refuse();
      mount(<PasskeyButton />, locale);
      await press('passkey.signInButton', locale);
    },
  },
  {
    surface: 'hosted phone',
    path: '/phone-otp/start',
    shows: 'phoneOtp.error.hostedFailed',
    submit: async (locale, refuse) => {
      mount(<PhoneOTP />, locale);
      await type('phoneOtp.phoneLabel', '01000000000', locale);
      await press('phoneOtp.sendSubmit', locale);
      const frame = await screen.findByTestId<HTMLIFrameElement>('phoneotp-hosted-frame');
      await act(async () => {});
      act(() => {
        window.dispatchEvent(new MessageEvent('message', {
          origin: WIDGET_ORIGIN, source: frame.contentWindow, data: { type: 'AUTH_FAILED' },
        }));
      });
      refuse();
      await press('phoneOtp.retryHosted', locale);
      // The widget's own failure shows the same line; wait for the answer to the retry.
      await waitFor(() => expect(answered).toBe(true));
    },
  },
  {
    surface: 'creating an organization (not an auth form)',
    path: '/organization/create',
    shows: 'organization.create.error',
    submit: async (locale, refuse) => {
      signedIn = true;
      refuse();
      mount(<CreateOrganization />, locale);
      await type('organization.create.name', 'Acme', locale);
      await press('organization.create.submit', locale);
    },
  },
];

const shapes = [
  { transport: 'HTTP/1.1', statusText: 'Unauthorized' },
  // No reason phrase exists on this protocol.
  { transport: 'HTTP/2', statusText: '' },
];
const cases = surfaces.flatMap((surface) =>
  shapes.flatMap((shape) => (['en', 'ar'] as const).map((locale) => ({ ...surface, ...shape, locale }))));

describe('a refusal that only repeats its HTTP status (AO-431)', () => {
  it.each(cases)(
    '$surface over $transport shows its own line in $locale',
    async ({ path, shows, submit, statusText, locale }) => {
      const body = { code: 'UNAUTHORIZED', error: 'Unauthorized' };
      await submit(locale, () => { refusal = { path, answer: { status: 401, statusText, body } }; });
      await waitFor(() => expect(answered).toBe(true));
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });

      expect(screen.getByRole('alert').textContent).toBe(text(shows, locale));
      expect(document.body.textContent).not.toMatch(/unauthorized/i);
    },
  );
});

/**
 * Why `verifiesCode` (AO-421) stays beside the rule above: the server's other
 * 401s on a code request are sentences, not status phrases, so nothing about
 * their wording says they are not about the code.
 */
it.each([
  ['a step-up with no session', { code: 'UNAUTHORIZED', message: 'Sign in to continue.' }],
  ['a refused publishable key', { error: 'invalid publishable key' }],
])('a code form never shows the English sentence of %s in Arabic', async (_name, body) => {
  refusal = { path: '/email-otp/verify-email', answer: { status: 401, statusText: '', body } };
  mount(<VerificationPending email={user.email} method="code" />, 'ar');
  await screen.findByTestId('verify-code-pending');
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '123456' } });
  fireEvent.submit(screen.getByTestId('verify-code-pending'));

  expect((await screen.findByRole('alert')).textContent).toBe(
    text('common.error.tryAgainOrNewCode', 'ar').replace('{action}', text('verifyPending.resendCode', 'ar')),
  );
});
