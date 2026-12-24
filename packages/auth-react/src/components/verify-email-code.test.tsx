// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { catalogs, type MessageKey } from '@authowl/core/i18n';
import type { PublicConfig } from '@authowl/core';
import { AuthOwlProvider } from '../provider';
import { makePublicConfig } from '../test-fixtures';
import { PasskeyManager } from './PasskeyManager';
import { PasskeyOffer } from './PasskeyOffer';
import { PasskeyOfferGate } from './PasskeyOfferGate';
import { SignIn } from './SignIn';
import { SignUp } from './SignUp';
import { UserProfile } from './UserProfile';
import { VerificationPending } from './VerificationPending';
import { VerifyEmail } from './VerifyEmail';

/**
 * Verifying an email by typed code, on the REAL provider, client, session store
 * and catalog. Only the network is fake, and it keeps the state a server keeps:
 * the session's user turns verified when the server accepts a code, and not
 * before, so "the button appears without a reload" is proven by the store.
 */

const widget = vi.hoisted(() => ({ actions: [] as unknown[] }));
vi.mock('./captcha-loader', () => ({
  loadCaptcha: async () => ({
    render: (_node: unknown, options: { action: string; callback: (token: string) => void }) => {
      widget.actions.push(options.action);
      setTimeout(() => options.callback(`token-for-${options.action}`), 0);
      return 'widget-1';
    },
    execute: () => undefined,
    remove: () => undefined,
    reset: () => undefined,
  }),
}));

const EMAIL = 'mona@example.test';
const RIGHT_CODE = '123456';
const WRONG_CODE = '000000';
/** Not a credential: a marker built at run time, so any leak is searchable. */
const typedSecret = ['typed', 'only', 'in', 'memory', '42'].join('-');

type Refusal = { status: number; body?: Record<string, unknown> };
type Call = { path: string; url: string; body: Record<string, unknown> | null; headers: Headers };

let calls: Call[];
let server: {
  user: Record<string, unknown> | null;
  signedIn: boolean;
  config: PublicConfig;
  passkeys: unknown[];
  verifyRefusal: Refusal | null;
  sendRefusal: Refusal | null;
  signInRefusals: Array<Refusal | 'two-factor'>;
};
let usernameRefusal: Refusal | null;
let project = 0;

const userRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'user-1',
  email: EMAIL,
  emailVerified: false,
  name: 'Mona',
  image: null,
  twoFactorEnabled: false,
  createdAt: '2026-07-10T08:00:00.000Z',
  updatedAt: '2026-07-10T08:00:00.000Z',
  ...overrides,
});
const answer = (refusal: Refusal) => Response.json(refusal.body ?? {}, { status: refusal.status });

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : null;
  const url = new URL(request ? request.url : String(input));
  const raw = init?.body ?? (request ? await request.clone().text() : null);
  const path = url.pathname.replace(/^.*\/auth(?=\/)/, '');
  calls.push({
    path,
    url: url.href,
    body: typeof raw === 'string' && raw ? JSON.parse(raw) as Record<string, unknown> : null,
    headers: new Headers(init?.headers ?? request?.headers),
  });
  if (url.pathname.endsWith('/public-config')) return Response.json(server.config);
  if (path === '/get-session') {
    return Response.json(server.signedIn && server.user
      ? { user: server.user, session: { id: 'session-1', userId: 'user-1', expiresAt: '2099-01-01T00:00:00.000Z' } }
      : null);
  }
  if (path === '/email-otp/send-verification-otp') {
    return server.sendRefusal ? answer(server.sendRefusal) : Response.json({ success: true });
  }
  if (path === '/email-otp/verify-email') {
    if (server.verifyRefusal) return answer(server.verifyRefusal);
    if (calls.at(-1)!.body?.otp !== RIGHT_CODE) return answer({ status: 400, body: { code: 'INVALID_OTP', message: 'Invalid OTP' } });
    server.user = { ...(server.user ?? userRow()), emailVerified: true };
    return Response.json({ status: true, token: null, user: server.user });
  }
  if (path === '/sign-up/email') return Response.json({ sessionCreated: false, user: userRow() });
  if (path === '/sign-in/email') {
    const refusal = server.signInRefusals.shift();
    if (refusal === 'two-factor') return Response.json({ twoFactorRedirect: true });
    if (refusal) return answer(refusal);
    server.user = server.user ?? userRow({ emailVerified: true });
    server.signedIn = true;
    return Response.json({ redirect: false, user: server.user });
  }
  if (path === '/sign-in/username' && usernameRefusal) return answer(usernameRefusal);
  if (path === '/passkey/list-user-passkeys') return Response.json(server.passkeys);
  if (path === '/list-accounts') return Response.json([]);
  return Response.json({ status: true, success: true });
};

function mount(children: React.ReactNode, locale: 'en' | 'ar' = 'en') {
  return render(
    <AuthOwlProvider
      publishableKey={`pk_live_11111111-1111-1111-1111-111111111111_verifycode${String(project).padStart(10, '0')}`}
      apiUrl="https://auth.preview.test"
      fetch={fakeFetch}
      locale={locale}
    >
      {children}
    </AuthOwlProvider>,
  );
}
const text = (key: MessageKey, locale: 'en' | 'ar' = 'en') => catalogs[locale][key];
const to = (path: string) => calls.filter((call) => call.path === path);
const sends = () => to('/email-otp/send-verification-otp');
const verifies = () => to('/email-otp/verify-email');
const button = (key: MessageKey, locale: 'en' | 'ar' = 'en') => screen.findByRole<HTMLButtonElement>('button', { name: text(key, locale) });
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
/** The label also holds the typed digits, drawn as cells, so its text changes as the user types. */
const codeField = () => screen.findByRole<HTMLInputElement>('textbox', { name: (name) =>
  [text('verifyPending.codeLabel'), text('verifyPending.codeLabel', 'ar')].some((label) => name.startsWith(label)) });
async function typeCode(code: string) {
  fireEvent.change(await codeField(), { target: { value: code } });
}
async function press(key: MessageKey, locale: 'en' | 'ar' = 'en') {
  const control = await button(key, locale);
  await waitFor(() => expect(control.disabled).toBe(false));
  fireEvent.click(control);
}
async function signUpToPending(locale: 'en' | 'ar' = 'en') {
  const label = (key: MessageKey) => screen.findByLabelText(text(key, locale), { selector: 'input' });
  fireEvent.change(await label('common.emailLabel'), { target: { value: EMAIL } });
  fireEvent.change(await label('common.passwordLabel'), { target: { value: typedSecret } });
  await press('signUp.submit', locale);
  await screen.findByTestId('verify-code-pending');
}
async function signInToVerify(locale: 'en' | 'ar' = 'en') {
  fireEvent.change(await screen.findByLabelText(text('common.emailLabel', locale)), { target: { value: EMAIL } });
  fireEvent.change(await screen.findByLabelText(text('common.passwordLabel', locale), { selector: 'input' }), { target: { value: typedSecret } });
  await press('signIn.submit', locale);
  await screen.findByTestId('verify-code-send');
}
const UNVERIFIED_REFUSAL: Refusal = { status: 403, body: { code: 'EMAIL_NOT_VERIFIED', message: 'Email not verified' } };
const WRONG_PASSWORD: Refusal = { status: 401, body: { code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password' } };

beforeEach(() => {
  project += 1;
  calls = [];
  usernameRefusal = null;
  widget.actions.length = 0;
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  Object.defineProperty(window, 'PublicKeyCredential', { value: class {}, configurable: true });
  server = {
    user: userRow(),
    signedIn: true,
    config: makePublicConfig({
      environmentId: '11111111-1111-1111-1111-111111111111',
      authBaseUrl: 'https://auth.preview.test/api/projects/11111111-1111-1111-1111-111111111111/auth',
      enabledMethods: ['password', 'passkey'],
      authentication: {
        email: { signUp: true, signIn: ['password'] },
        phone: { signUp: false, signIn: false },
        password: { signUp: true, add: true, minLength: 8, maxLength: 128 },
        passkey: { signIn: true, add: true, relyingPartyId: 'localhost' },
        username: { collectOnSignUp: false, signIn: true },
      },
      emailVerification: { required: true, method: 'code' },
      socialProviders: ['google'],
    }),
    passkeys: [],
    verifyRefusal: null,
    sendRefusal: null,
    signInRefusals: [],
  };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(window as unknown as Record<string, unknown>, 'PublicKeyCredential');
});

describe('mail goes out only on a press', () => {
  const surfaces: Array<[string, () => React.ReactNode, string]> = [
    ['UserProfile email row', () => <UserProfile defaultSection="email" />, 'verify-code-send'],
    ['PasskeyManager', () => <PasskeyManager />, 'verify-code-send'],
    ['the offer after sign-up', () => <PasskeyOffer variant="sign-up" onComplete={() => undefined} />, 'verify-code-send'],
    ['VerificationPending', () => <VerificationPending email={EMAIL} method="code" />, 'verify-code-pending'],
  ];
  it.each(surfaces)('%s mails nothing on render, StrictMode included', async (_name, surface, testId) => {
    mount(<React.StrictMode>{surface()}</React.StrictMode>);
    await screen.findByTestId(testId);
    await settle();
    expect(sends()).toHaveLength(0);
    expect(to('/send-verification-email')).toHaveLength(0);
  });

  it('mails nothing when a failed link or a refused sign-in opens the step', async () => {
    window.history.replaceState(null, '', '/?error=INVALID_TOKEN');
    mount(<VerifyEmail />);
    await screen.findByTestId('verify-code-send');
    await settle();
    expect(sends()).toHaveLength(0);
    cleanup();

    server.signedIn = false;
    server.signInRefusals = [UNVERIFIED_REFUSAL];
    mount(<SignIn />);
    await signInToVerify();
    await settle();
    expect(sends()).toHaveLength(0);
  });

  it('sends one mail for one press, however often it is pressed while that mail is on its way', async () => {
    mount(<PasskeyManager />);
    const send = await button('verifyCode.send');
    await waitFor(() => expect(send.disabled).toBe(false));
    fireEvent.click(send);
    fireEvent.click(send);
    fireEvent.submit(send.closest('form')!);
    await screen.findByTestId('verify-code-pending');
    expect(sends().map((call) => call.body)).toEqual([{ email: EMAIL, type: 'email-verification' }]);

    await press('verifyPending.resendCode');
    await screen.findByText(text('verifyPending.resent'));
    expect(sends()).toHaveLength(2);
  });

  it('runs the challenge for the verifyEmail action', async () => {
    server.config = { ...server.config, captcha: { provider: 'turnstile', siteKey: 'site-key' } } as PublicConfig;
    mount(<PasskeyManager />);
    await press('verifyCode.send');
    await screen.findByTestId('verify-code-pending');
    expect(widget.actions).toEqual(['auth_verify_email']);
  });
});

describe('a signed-in user verifies in place', () => {
  it('the passkey button replaces the step without a reload, and the list stays', async () => {
    server.passkeys = [{ id: 'p1', name: 'Work laptop', publicKey: 'a2V5', userId: 'user-1', credentialID: 'Y3JlZA', counter: 1, deviceType: 'multiDevice', backedUp: true, transports: 'internal', createdAt: '2026-07-11T08:00:00.000Z' }];
    mount(<PasskeyManager />);
    expect(await screen.findByText(text('verifyCode.passkey'))).toBeTruthy();
    expect(await screen.findByText('Work laptop')).toBeTruthy();
    expect(screen.queryByRole('button', { name: text('passkeys.add') })).toBeNull();

    await press('verifyCode.send');
    await typeCode(RIGHT_CODE);

    expect(await button('passkeys.add')).toBeTruthy();
    expect(screen.queryByText(text('verifyCode.passkey'))).toBeNull();
    expect('password' in verifies()[0]!.body!).toBe(false);
  });

  it('the connect buttons come back without a reload, and the way there opens the email row', async () => {
    mount(<UserProfile />);
    fireEvent.click(await screen.findByRole('link', { name: text('userProfile.nav.social') }));
    expect(await screen.findByText(text('verifyCode.social'))).toBeTruthy();
    const connect = text('userProfile.social.connectProvider').replace('{provider}', 'Google');
    expect(screen.queryByRole('button', { name: connect })).toBeNull();

    await press('verifyCode.title');
    await press('verifyCode.send');
    await typeCode(RIGHT_CODE);
    expect(await screen.findByText(text('userProfile.email.newLabel'))).toBeTruthy();
    expect(screen.getByText(text('verifyCode.done'))).toBeTruthy();

    fireEvent.click(screen.getByRole('link', { name: text('userProfile.nav.social') }));
    expect(await screen.findByRole('button', { name: connect })).toBeTruthy();
    expect('password' in verifies()[0]!.body!).toBe(false);
  });

  it('verifies where changing the email is off, and then says so', async () => {
    server.config = { ...server.config, userModel: { ...server.config.userModel!, emailChange: false } };
    mount(<UserProfile defaultSection="email" />);
    await press('verifyCode.send');
    await typeCode(RIGHT_CODE);
    expect(await screen.findByTestId('email-change-disabled')).toBeTruthy();
    expect(screen.getByText(text('verifyCode.done'))).toBeTruthy();
    expect(screen.queryByText(text('userProfile.email.newLabel'))).toBeNull();
  });

  it('a phone user, who has no email, adds and links as before', async () => {
    server.user = userRow({ email: null, phoneNumber: '+201000000000' });
    mount(<PasskeyManager />);
    expect(await button('passkeys.add')).toBeTruthy();
    expect(screen.queryByTestId('verify-code-send')).toBeNull();
    cleanup();

    mount(<PasskeyOffer variant="sign-up" onComplete={() => undefined} />);
    expect(await button('signUp.passkeySubmit')).toBeTruthy();
    cleanup();

    mount(<PasskeyOfferGate><p>the app</p></PasskeyOfferGate>);
    expect(await button('passkeyOffer.submit')).toBeTruthy();
    cleanup();

    mount(<UserProfile defaultSection="social" />);
    expect(await screen.findByRole('button', { name: 'Connect Google' })).toBeTruthy();
  });

  it('the offer after sign-in stays silent until the email is verified', async () => {
    mount(<PasskeyOfferGate><p>the app</p></PasskeyOfferGate>);
    await waitFor(() => expect(to('/get-session').length).toBeGreaterThan(0));
    await settle();
    expect(screen.getByText('the app')).toBeTruthy();
    expect(screen.queryByTestId('passkey-offer')).toBeNull();
    expect(to('/passkey/list-user-passkeys')).toHaveLength(0);
    cleanup();

    server.user = userRow({ emailVerified: true });
    mount(<PasskeyOfferGate><p>the app</p></PasskeyOfferGate>);
    expect(await screen.findByTestId('passkey-offer')).toBeTruthy();
  });
});

describe('the offer after sign-up', () => {
  it('turns into the passkey button once the email is verified', async () => {
    mount(<PasskeyOffer variant="sign-up" onComplete={() => undefined} />);
    expect(await screen.findByText(text('verifyCode.passkey'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: text('signUp.passkeySubmit') })).toBeNull();
    await press('verifyCode.send');
    await typeCode(RIGHT_CODE);
    expect(await button('signUp.passkeySubmit')).toBeTruthy();
  });

  it('can be skipped at every moment, a request in flight included', async () => {
    const skipped = vi.fn();
    mount(<PasskeyOffer variant="sign-up" onComplete={skipped} />);
    await screen.findByTestId('verify-code-send');
    const skip = () => screen.getByRole<HTMLButtonElement>('button', { name: text('signUp.passkeySkip') });
    fireEvent.click(skip());
    expect(skipped).toHaveBeenCalledTimes(1);

    await press('verifyCode.send');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: text('common.sending') }).disabled).toBe(true);
    fireEvent.click(skip());
    expect(skipped).toHaveBeenCalledTimes(2);

    await typeCode(WRONG_CODE);
    await screen.findByRole('alert');
    fireEvent.click(skip());
    expect(skipped).toHaveBeenCalledTimes(3);
    expect(skipped).toHaveBeenLastCalledWith(false);
  });
});

describe('a refused code', () => {
  async function refusedWith(refusal: Refusal, locale: 'en' | 'ar' = 'en') {
    server.verifyRefusal = refusal;
    mount(<VerificationPending email={EMAIL} method="code" />, locale);
    await typeCode(WRONG_CODE);
    return (await screen.findByRole('alert')).textContent;
  }

  it('a dead code asks for a new one, and the new one starts clean', async () => {
    expect(await refusedWith({ status: 403, body: { code: 'TOO_MANY_ATTEMPTS', message: 'Too many attempts' } }))
      .toBe(text('serverError.TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE'));

    server.verifyRefusal = null;
    await press('verifyPending.resendCode');
    await screen.findByText(text('verifyPending.resent'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect((await codeField()).value).toBe('');
    await typeCode(RIGHT_CODE);
    expect((await screen.findByTestId('verify-code-success')).textContent).toContain(text('verifyEmail.success'));
  });

  it('a locked address keeps its wait, because a new code would not help', async () => {
    expect(await refusedWith({ status: 429, body: { code: 'RATE_LIMITED', message: 'Too many', retryAfterSeconds: 300 } }))
      .toBe('Too many attempts. Try again in 5 minutes.');
    cleanup();
    expect(await refusedWith({ status: 429, body: { code: 'TOO_MANY_ATTEMPTS', message: 'Too many', retryAfterSeconds: 300 } }))
      .toBe('Too many attempts. Try again in 5 minutes.');
  });

  it('a wrong code says so', async () => {
    expect(await refusedWith({ status: 400, body: { code: 'INVALID_OTP', message: 'Invalid OTP' } }))
      .toBe(text('serverError.INVALID_OTP'));
  });
});

describe('sign-up and sign-in carry the typed password with the code', () => {
  it('sign-up verifies with it, then signs in through the ordinary door', async () => {
    server.signedIn = false;
    server.user = null;
    const onSignedUp = vi.fn();
    server.config = { ...server.config, authentication: { ...server.config.authentication!, passkey: { signIn: false, add: false } } };
    mount(<SignUp onSignedUp={onSignedUp} />);
    await signUpToPending();
    await typeCode(RIGHT_CODE);

    await waitFor(() => expect(onSignedUp).toHaveBeenCalledTimes(1));
    expect(sends()).toHaveLength(0);
    expect(verifies().map((call) => call.body)).toEqual([{ email: EMAIL, otp: RIGHT_CODE, password: typedSecret }]);
    expect(to('/sign-in/email').map((call) => call.body)).toEqual([{ email: EMAIL, password: typedSecret }]);
  });

  it('sign-in opens the step for an unverified account, then finishes the sign-in', async () => {
    server.signedIn = false;
    server.signInRefusals = [UNVERIFIED_REFUSAL];
    const onSignedIn = vi.fn();
    mount(<SignIn onSignedIn={onSignedIn} />);
    await signInToVerify();
    await press('verifyCode.send');
    await typeCode(RIGHT_CODE);

    await waitFor(() => expect(onSignedIn).toHaveBeenCalledTimes(1));
    expect(verifies().map((call) => call.body)).toEqual([{ email: EMAIL, otp: RIGHT_CODE, password: typedSecret }]);
    expect(to('/sign-in/email')).toHaveLength(2);
  });

  it('each request of the way in runs its own challenge, and brings that answer', async () => {
    server.signedIn = false;
    server.signInRefusals = [UNVERIFIED_REFUSAL];
    server.config = { ...server.config, captcha: { provider: 'turnstile', siteKey: 'site-key' } } as PublicConfig;
    const onSignedIn = vi.fn();
    mount(<SignIn onSignedIn={onSignedIn} />);
    await signInToVerify();
    await press('verifyCode.send');
    await typeCode(RIGHT_CODE);
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledTimes(1));

    expect(widget.actions).toEqual(['auth_signin', 'auth_verify_email', 'auth_signin']);
    const answers = (path: string) => to(path).map((call) =>
      [...call.headers.values()].find((value) => value.startsWith('token-for-')));
    expect(answers('/email-otp/send-verification-otp')).toEqual(['token-for-auth_verify_email']);
    expect(answers('/sign-in/email')).toEqual(['token-for-auth_signin', 'token-for-auth_signin']);
  });

  it('a username sign-in has no address to verify, so it keeps the message', async () => {
    server.signedIn = false;
    usernameRefusal = UNVERIFIED_REFUSAL;
    mount(<SignIn />);
    await press('signIn.useUsername');
    fireEvent.change(await screen.findByLabelText(text('common.usernameLabel')), { target: { value: 'mona' } });
    fireEvent.change(screen.getByLabelText(text('common.passwordLabel'), { selector: 'input' }), { target: { value: typedSecret } });
    await press('signIn.submit');
    expect((await screen.findByRole('alert')).textContent).toBe(text('serverError.EMAIL_NOT_VERIFIED'));
    expect(screen.queryByTestId('verify-code-send')).toBeNull();
  });

  it.each(['sign-up', 'sign-in'])('%s: a second factor is asked for after the code', async (door) => {
    server.signedIn = false;
    server.signInRefusals = door === 'sign-in' ? [UNVERIFIED_REFUSAL, 'two-factor'] : ['two-factor'];
    mount(door === 'sign-in' ? <SignIn /> : <SignUp />);
    if (door === 'sign-in') { await signInToVerify(); await press('verifyCode.send'); } else await signUpToPending();
    await typeCode(RIGHT_CODE);
    expect(await screen.findByText(text('mfa.challenge.title'))).toBeTruthy();
  });

  it.each(['sign-up', 'sign-in'])('%s: an older server that ignored the password ends at a reset, never at the code again', async (door) => {
    server.signedIn = false;
    server.signInRefusals = door === 'sign-in' ? [UNVERIFIED_REFUSAL, WRONG_PASSWORD] : [WRONG_PASSWORD];
    mount(door === 'sign-in' ? <SignIn resetPasswordUrl="https://app.example.test/reset" /> : <SignUp />);
    if (door === 'sign-in') { await signInToVerify(); await press('verifyCode.send'); } else await signUpToPending();
    await typeCode(RIGHT_CODE);

    const end = await screen.findByTestId('verify-reset-password');
    expect(within(end).getByRole('status').textContent).toBe('Your email is verified. Reset your password to sign in.');
    expect(screen.queryByTestId('verify-code-pending')).toBeNull();
    if (door === 'sign-in') {
      fireEvent.click(within(end).getByRole('button'));
      expect(await screen.findByTestId('forgot-form')).toBeTruthy();
    }
  });

  it('a sign-in that failed for another reason says that, and retries without a second code', async () => {
    server.signedIn = false;
    server.signInRefusals = [{ status: 429, body: { code: 'RATE_LIMITED', message: 'Too many', retryAfterSeconds: 120 } }];
    const onSignedUp = vi.fn();
    server.config = { ...server.config, authentication: { ...server.config.authentication!, passkey: { signIn: false, add: false } } };
    mount(<SignUp onSignedUp={onSignedUp} />);
    await signUpToPending();
    await typeCode(RIGHT_CODE);
    expect((await screen.findByRole('alert')).textContent).toBe('Too many attempts. Try again in 2 minutes.');
    expect(screen.getByText(text('verifyCode.done'))).toBeTruthy();
    expect(screen.queryByText(text('verifyCode.resetToSignIn'))).toBeNull();

    await press('signIn.submit');
    await waitFor(() => expect(onSignedUp).toHaveBeenCalledTimes(1));
    expect(verifies()).toHaveLength(1);
  });

  it('keeps the password out of storage, logs, errors, URLs, headers and the page', async () => {
    const stored = vi.spyOn(Storage.prototype, 'setItem');
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined));
    const posted = vi.spyOn(BroadcastChannel.prototype, 'postMessage');
    const thrown: unknown[] = [];
    const onError = (event: ErrorEvent | PromiseRejectionEvent) => thrown.push('reason' in event ? event.reason : event.error);
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onError);

    server.signedIn = false;
    server.signInRefusals = [UNVERIFIED_REFUSAL, WRONG_PASSWORD];
    mount(<SignIn />);
    await signInToVerify();
    await press('verifyCode.send');
    await typeCode(WRONG_CODE);
    await screen.findByRole('alert');
    await typeCode(RIGHT_CODE);
    await screen.findByTestId('verify-reset-password');

    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onError);
    const carriers = calls.filter((call) => JSON.stringify(call.body)?.includes(typedSecret));
    expect(new Set(carriers.map((call) => call.path))).toEqual(new Set(['/sign-in/email', '/email-otp/verify-email']));
    const elsewhere = JSON.stringify([
      stored.mock.calls,
      Object.entries(localStorage),
      Object.entries(sessionStorage),
      logs.flatMap((log) => log.mock.calls.map(String)),
      posted.mock.calls,
      thrown.map(String),
      window.location.href,
      window.history.state,
      document.cookie,
      calls.map((call) => [call.url, ...call.headers.entries()]),
    ]);
    expect(elsewhere).not.toContain(typedSecret);
    expect(document.body.innerHTML).not.toContain(typedSecret);
  });
});

describe('<VerifyEmail/> after a failed link', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/?error=INVALID_TOKEN');
    server.signedIn = false;
  });

  it('mails a code, never a link, claims no account, and ends verified', async () => {
    const onVerified = vi.fn();
    const view = mount(<VerifyEmail onVerified={() => onVerified()} />);
    fireEvent.change(await screen.findByLabelText(text('common.emailLabel')), { target: { value: EMAIL } });
    expect(screen.getByText(text('verifyEmail.fromProfile'))).toBeTruthy();
    await press('verifyCode.send');
    await screen.findByTestId('verify-code-pending');
    expect(document.body.textContent).toContain(text('verifyEmail.codeSent').replace('{email}', EMAIL));
    expect(document.body.textContent).not.toContain(text('verifyPending.codeBody').replace('{email}', EMAIL));

    await typeCode(RIGHT_CODE);
    expect((await screen.findByTestId('verify-success')).textContent).toBe(text('verifyEmail.success'));
    expect(onVerified).toHaveBeenCalledTimes(1);
    expect(to('/send-verification-email')).toHaveLength(0);
    expect('password' in verifies()[0]!.body!).toBe(false);
    view.unmount();
  });

  it('lets the user correct the address', async () => {
    mount(<VerifyEmail />);
    fireEvent.change(await screen.findByLabelText(text('common.emailLabel')), { target: { value: 'mnoa@example.test' } });
    await press('verifyCode.send');
    await press('emailOtp.changeEmail');
    fireEvent.change(await screen.findByLabelText(text('common.emailLabel')), { target: { value: EMAIL } });
    await press('verifyCode.send');
    await screen.findByTestId('verify-code-pending');
    expect(sends().map((call) => call.body?.email)).toEqual(['mnoa@example.test', EMAIL]);
  });
});

describe('Arabic', () => {
  /** The only Latin text allowed: what the fixtures, not the SDK, put there. */
  const latin = (root: HTMLElement) => (root.textContent ?? '')
    .replaceAll(EMAIL, '').replaceAll('Mona', '').replaceAll('Google', '').replaceAll('AuthOwl', '')
    .match(/[A-Za-z]{2,}/g);

  it.each([
    ['PasskeyManager', () => <PasskeyManager />],
    ['the offer after sign-up', () => <PasskeyOffer variant="sign-up" onComplete={() => undefined} />],
    ['the email row', () => <UserProfile defaultSection="email" showBranding={false} />],
  ] as Array<[string, () => React.ReactNode]>)('%s has no English at any stage', async (_name, surface) => {
    const { container } = mount(surface(), 'ar');
    await screen.findByTestId('verify-code-send');
    expect(latin(container)).toBeNull();
    await press('verifyCode.send', 'ar');
    await screen.findByTestId('verify-code-pending');
    expect(latin(container)).toBeNull();
    server.verifyRefusal = { status: 403, body: { code: 'TOO_MANY_ATTEMPTS', message: 'Too many attempts' } };
    await typeCode(WRONG_CODE);
    expect((await screen.findByRole('alert')).textContent).toBe(text('serverError.TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE', 'ar'));
    expect(latin(container)).toBeNull();
    server.verifyRefusal = null;
    await typeCode(RIGHT_CODE);
    await waitFor(() => expect(screen.queryByTestId('verify-code-pending')).toBeNull());
    await settle();
    expect(latin(container)).toBeNull();
  });

  it('the failed link, the sign-in step and the reset ending have none either', async () => {
    window.history.replaceState(null, '', '/?error=INVALID_TOKEN');
    server.signedIn = false;
    const page = mount(<VerifyEmail />, 'ar');
    fireEvent.change(await screen.findByLabelText(text('common.emailLabel', 'ar')), { target: { value: EMAIL } });
    expect(latin(page.container)).toBeNull();
    await press('verifyCode.send', 'ar');
    await screen.findByTestId('verify-code-pending');
    expect(latin(page.container)).toBeNull();
    cleanup();

    server.signInRefusals = [UNVERIFIED_REFUSAL, WRONG_PASSWORD];
    const form = mount(<SignIn showBranding={false} />, 'ar');
    await signInToVerify('ar');
    expect(latin(form.container)).toBeNull();
    await press('verifyCode.send', 'ar');
    await typeCode(RIGHT_CODE);
    await screen.findByTestId('verify-reset-password');
    expect(latin(form.container)).toBeNull();
  });

  it('a server refusal that only names the rule is translated', async () => {
    server.verifyRefusal = { status: 403, body: { code: 'EMAIL_VERIFICATION_REQUIRED', message: 'Verify your email to add a passkey.' } };
    mount(<VerificationPending email={EMAIL} method="code" />, 'ar');
    await typeCode(WRONG_CODE);
    expect((await screen.findByRole('alert')).textContent).toBe(text('serverError.EMAIL_VERIFICATION_REQUIRED', 'ar'));
  });
});
