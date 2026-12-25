// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { catalogs, type MessageKey as SharedKey } from '@authowl/core/i18n';
import { emailChangeCatalogs, type EmailChangeMessageKey } from '@authowl/core/i18n/email-change';
import type { PublicConfig } from '@authowl/core';
import { useAuthClient } from '../hooks';
import { AuthOwlProvider } from '../provider';
import { makePublicConfig } from '../test-fixtures';
import { UserProfile } from './UserProfile';

/**
 * Changing and adding an email by typed codes, on the REAL provider, client,
 * session store and catalog. The fake network keeps what the server keeps: the
 * codes in force, what the first one proved, and the user's email, which moves
 * only when the last step is accepted.
 */

type Locale = 'en' | 'ar';
type Refusal = { status: number; body?: Record<string, unknown> };
type Call = { path: string; url: string; body: Record<string, unknown> | null };

const CURRENT = '/email-change/current-code';
const REQUEST = '/email-otp/request-email-change';
const CHANGE = '/email-otp/change-email';
const EMAIL = 'mona@example.test';
const NEW_EMAIL = 'mona.new@example.test';
const TAKEN = 'taken@example.test';
const CURRENT_CODE = '123456';
const NEW_CODE = '654321';
const WRONG_CODE = '000000';

const refusal = (status: number, code: string, message: string, more: Record<string, unknown> = {}): Refusal =>
  ({ status, body: { code, message, ...more } });
const PROOF_REQUIRED = refusal(403, 'EMAIL_CHANGE_PROOF_REQUIRED', 'Confirm your current email with a code before changing it.');
const NOT_FRESH = refusal(403, 'SESSION_NOT_FRESH', 'Sign in again before making this security change.');
const INVALID_OTP = refusal(400, 'INVALID_OTP', 'Invalid OTP');

let calls: Call[];
let mails: string[];
let project = 0;
let server: {
  user: Record<string, unknown>;
  signedIn: boolean;
  config: PublicConfig;
  /** What step two proved: the one new address it holds for. */
  proof: string | null;
  codes: { current: string | null; next: string | null };
  /** The next answer of a step, in place of its own. */
  refuse: Record<string, Refusal | undefined>;
  /** The step does its work, and the answer is lost. */
  loseAnswerOf: string | null;
  /** No read of the session gets an answer. */
  sessionUnreachable: boolean;
  /** Reads of the session wait for this. */
  sessionHeld: Promise<void> | null;
  /** The sign-in is older than five minutes. */
  signInIsOld: boolean;
  secondFactorDue: boolean;
};

const userRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'user-1',
  email: EMAIL,
  emailVerified: true,
  name: 'Mona',
  image: null,
  twoFactorEnabled: false,
  createdAt: '2026-07-10T08:00:00.000Z',
  updatedAt: '2026-07-10T08:00:00.000Z',
  ...overrides,
});
const phoneUser = () => userRow({ email: null, emailVerified: false, phoneNumber: '+201000000000' });

function step(path: string, body: Record<string, unknown>): Refusal | null {
  const forced = server.refuse[path];
  if (forced) return forced;
  const newEmail = String(body.newEmail ?? '').toLowerCase();
  if (path === CURRENT) {
    if (server.signInIsOld) return NOT_FRESH;
    if (!server.user.email) return refusal(400, 'NO_CURRENT_EMAIL', 'This account has no email address to send a code to.');
    server.codes.current = CURRENT_CODE;
    mails.push(String(server.user.email));
    return null;
  }
  if (path === REQUEST) {
    if (body.otp) {
      if (body.otp !== server.codes.current) return INVALID_OTP;
      server.codes.current = null;
    } else if (server.proof !== newEmail) {
      if (server.user.email) return PROOF_REQUIRED;
      if (server.secondFactorDue) return refusal(403, 'SECOND_FACTOR_REQUIRED', 'Confirm with your second factor.');
    }
    server.proof = newEmail;
    // Taken or free, the answer is the same.
    server.codes.next = newEmail === TAKEN ? null : NEW_CODE;
    if (newEmail !== TAKEN) mails.push(newEmail);
    return null;
  }
  if (server.proof !== newEmail) return PROOF_REQUIRED;
  if (!server.codes.next || body.otp !== server.codes.next) return INVALID_OTP;
  server.proof = null;
  server.user = { ...server.user, email: newEmail, emailVerified: true };
  return null;
}

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : null;
  const url = new URL(request ? request.url : String(input));
  const raw = init?.body ?? (request ? await request.clone().text() : null);
  const path = url.pathname.replace(/^.*\/auth(?=\/)/, '');
  const body = typeof raw === 'string' && raw ? JSON.parse(raw) as Record<string, unknown> : null;
  calls.push({ path, url: url.href, body });
  if (url.pathname.endsWith('/public-config')) return Response.json(server.config);
  if (path === '/get-session') {
    if (server.sessionUnreachable) throw new TypeError('network down');
    await server.sessionHeld;
    return Response.json(server.signedIn
      ? { user: server.user, session: { id: 'session-1', userId: 'user-1', expiresAt: '2099-01-01T00:00:00.000Z' } }
      : null);
  }
  if (path === CURRENT || path === REQUEST || path === CHANGE) {
    const refused = step(path, body ?? {});
    if (server.loseAnswerOf === path) throw new TypeError('network down');
    return refused
      ? Response.json(refused.body ?? {}, { status: refused.status })
      : Response.json({ success: true });
  }
  if (path === '/two-factor/verify-totp') {
    server.secondFactorDue = false;
    return Response.json({ status: true });
  }
  if (path === '/sign-out') {
    server.signedIn = false;
    return Response.json({ success: true });
  }
  if (path === '/list-accounts') return Response.json([]);
  return Response.json({ status: true, success: true });
};

let client: ReturnType<typeof useAuthClient>;
function ClientHandle() {
  client = useAuthClient();
  return null;
}
function mount(locale: Locale = 'en') {
  return render(
    <React.StrictMode>
      <AuthOwlProvider
        publishableKey={`pk_live_11111111-1111-1111-1111-111111111111_changecode${String(project).padStart(10, '0')}`}
        apiUrl="https://auth.preview.test"
        fetch={fakeFetch}
        locale={locale}
      >
        <ClientHandle />
        <UserProfile defaultSection="email" />
      </AuthOwlProvider>
    </React.StrictMode>,
  );
}

type MessageKey = SharedKey | EmailChangeMessageKey;
const text = (key: MessageKey, locale: Locale = 'en') => ({ ...catalogs[locale], ...emailChangeCatalogs[locale] })[key];
/** A text as the page shows it: `{email}` filled in. */
const filled = (key: MessageKey, email: string, locale: Locale = 'en') => text(key, locale).replace('{email}', email);
const to = (path: string) => calls.filter((call) => call.path === path);
const steps = () => calls.filter(({ path }) => [CURRENT, REQUEST, CHANGE].includes(path)).map(({ path, body }) => ({ path, body }));
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
const row = () => document.querySelector<HTMLElement>('[data-profile-section="email"]')!;
const form = () => screen.findByTestId('change-email');
const stage = (name: 'address' | 'current' | 'new') => waitFor(() => {
  expect(screen.getByTestId('change-email').dataset.stage).toBe(name);
});
async function press(key: MessageKey, locale: Locale = 'en') {
  const control = await within(await form()).findByRole<HTMLButtonElement>('button', { name: text(key, locale) });
  await waitFor(() => expect(control.disabled).toBe(false));
  fireEvent.click(control);
}
async function typeAddress(address = NEW_EMAIL) {
  const field = (await form()).querySelector<HTMLInputElement>('input[type="email"]')!;
  fireEvent.change(field, { target: { value: address } });
}
async function typeCode(code: string) {
  const field = (await form()).querySelector<HTMLInputElement>('input[autocomplete="one-time-code"]')!;
  fireEvent.change(field, { target: { value: code } });
}
async function reachCurrent(locale: Locale = 'en', address = NEW_EMAIL) {
  await typeAddress(address);
  await press('emailOtp.requestSubmit', locale);
  await stage('current');
}
async function reachNew(locale: Locale = 'en', address = NEW_EMAIL) {
  await reachCurrent(locale, address);
  await typeCode(CURRENT_CODE);
  await stage('new');
}
/** What a screen reader says with the code field. */
const described = () => document.getElementById(
  row().querySelector('input[autocomplete="one-time-code"]')!.getAttribute('aria-describedby')!,
)?.textContent;
const alertText = async () => (await within(row()).findByRole('alert')).textContent;
const withUserModel = (userModel: Record<string, unknown>) => {
  server.config = { ...server.config, userModel: { ...server.config.userModel!, ...userModel } } as PublicConfig;
};

beforeEach(() => {
  project += 1;
  calls = [];
  mails = [];
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  server = {
    user: userRow(),
    signedIn: true,
    config: makePublicConfig({
      environmentId: '11111111-1111-1111-1111-111111111111',
      authBaseUrl: 'https://auth.preview.test/api/projects/11111111-1111-1111-1111-111111111111/auth',
      enabledMethods: ['password'],
    }),
    proof: null,
    codes: { current: null, next: null },
    refuse: {},
    loseAnswerOf: null,
    sessionUnreachable: false,
    sessionHeld: null,
    signInIsOld: false,
    secondFactorDue: false,
  };
  withUserModel({ emailChangeByCode: true });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('a verified email changes with two codes', () => {
  it.each<Locale>(['en', 'ar'])('%s: a code from the current address, then one from the new one, and the row shows it', async (locale) => {
    mount(locale);
    await typeAddress('  Mona.New@example.test ');
    await press('emailOtp.requestSubmit', locale);
    await stage('current');
    expect((await form()).textContent).toContain(filled('verifyPending.codeBody', EMAIL, locale));
    expect((await form()).textContent).toContain(text('emailChange.noAccess', locale));
    expect(described()).toBe(filled('verifyPending.codeBody', EMAIL, locale));

    await typeCode(CURRENT_CODE);
    await stage('new');
    const asked = (await form()).textContent!;
    expect(asked).toContain(filled('verifyEmail.codeSent', 'Mona.New@example.test', locale));
    expect(asked).toContain(text('emailChange.noCode', locale));
    expect(described()).toBe(filled('verifyEmail.codeSent', 'Mona.New@example.test', locale));
    expect(asked).toContain(text('emailChange.otherDevices', locale));
    expect(asked).not.toContain(text('emailChange.noAccess', locale));
    expect(row().querySelector('.ba-profile-row-meta')!.textContent).toBe(EMAIL);

    await typeCode(NEW_CODE);
    const done = await screen.findByTestId('email-changed');
    expect(done.textContent).toBe(filled('emailChange.done', NEW_EMAIL, locale));
    expect(row().querySelector('.ba-profile-row-meta')!.textContent).toBe(NEW_EMAIL);
    expect(document.querySelector('.ba-profile-identity')!.textContent).toContain(NEW_EMAIL);
    await settle();
    expect(document.activeElement).toBe(done);
    expect(steps()).toEqual([
      { path: CURRENT, body: {} },
      { path: REQUEST, body: { newEmail: 'Mona.New@example.test', otp: CURRENT_CODE } },
      { path: CHANGE, body: { newEmail: 'Mona.New@example.test', otp: NEW_CODE } },
    ]);
  });

  it('mails nothing until the user presses', async () => {
    mount();
    await form();
    await typeAddress();
    await settle();
    expect(steps()).toEqual([]);
    expect(mails).toEqual([]);
  });

  it('mails once for each press, however often it is pressed while that mail is on its way', async () => {
    mount();
    await typeAddress();
    const hammer = async (key: MessageKey) => {
      const control = await within(await form()).findByRole('button', { name: text(key) });
      fireEvent.click(control);
      fireEvent.click(control);
      fireEvent.click(control);
      await settle();
    };
    await hammer('emailOtp.requestSubmit');
    await stage('current');
    expect(mails).toEqual([EMAIL]);
    await hammer('verifyPending.resendCode');
    expect(mails).toEqual([EMAIL, EMAIL]);
    expect((await form()).textContent).toContain(text('verifyPending.resent'));

    await typeCode(CURRENT_CODE);
    await stage('new');
    expect(mails).toEqual([EMAIL, EMAIL, NEW_EMAIL]);
    await hammer('verifyPending.resendCode');
    expect(mails).toEqual([EMAIL, EMAIL, NEW_EMAIL, NEW_EMAIL]);
    // The repeat needs no second code from the current address.
    expect(to(REQUEST).at(-1)!.body).toEqual({ newEmail: NEW_EMAIL });
  });

  it('asks for no mail when the address is the one the user has', async () => {
    mount();
    await typeAddress(EMAIL.toUpperCase());
    await press('emailOtp.requestSubmit');
    expect(await alertText()).toBe(text('serverError.EMAIL_IS_THE_SAME'));
    expect(steps()).toEqual([]);
  });

  it('goes back to the address to correct it, and starts over from there', async () => {
    mount();
    await reachCurrent();
    await press('common.cancel');
    await stage('address');
    await reachNew('en', 'typo@example.test');
    await press('emailOtp.changeEmail');
    await stage('address');
    expect((await form()).querySelector<HTMLInputElement>('input[type="email"]')!.value).toBe('typo@example.test');
    await reachNew();
    await typeCode(NEW_CODE);
    await screen.findByTestId('email-changed');
    expect(server.user.email).toBe(NEW_EMAIL);
  });

  it('shows the same for a taken address as for a free one, step by step', async () => {
    const seen = async (address: string) => {
      mount();
      const shown: string[] = [];
      const look = () => shown.push(row().innerHTML.replaceAll(address, '{new}').replace(/_r_\w+_|«\w+»|:r\w+:/g, 'id'));
      await reachNew('en', address);
      look();
      await press('verifyPending.resendCode');
      await settle();
      look();
      await typeCode(WRONG_CODE);
      await alertText();
      look();
      cleanup();
      server = { ...server, proof: null, codes: { current: null, next: null } };
      return shown;
    };
    const free = await seen(NEW_EMAIL);
    expect(await seen(TAKEN)).toEqual(free);
    expect(mails.filter((mail) => mail === TAKEN)).toEqual([]);
    expect(mails.filter((mail) => mail === NEW_EMAIL)).toHaveLength(2);
    expect(free[1]).not.toContain(text('verifyPending.resent'));
    expect(free[1]).toContain(text('emailChange.askedAgain'));
    expect(free[0]).not.toContain(text('emailChange.askedAgain'));
  });
});

describe('a user with no email adds one', () => {
  it.each<Locale>(['en', 'ar'])('%s: with only the code from the new address', async (locale) => {
    server.user = phoneUser();
    mount(locale);
    await form();
    expect(row().textContent).toContain(text('userProfile.email.unavailable', locale));
    // Closed, the row says what its button is for.
    fireEvent.click(row().querySelector('button[aria-expanded="true"]')!);
    fireEvent.click(within(row()).getByRole('button', { name: text('emailChange.add', locale) }));
    await form();
    await typeAddress();
    await press('emailOtp.requestSubmit', locale);
    await stage('new');
    await typeCode(NEW_CODE);
    expect((await screen.findByTestId('email-changed')).textContent).toBe(filled('emailChange.done', NEW_EMAIL, locale));
    expect(row().querySelector('.ba-profile-row-meta')!.textContent).toBe(NEW_EMAIL);
    expect(steps()).toEqual([
      { path: REQUEST, body: { newEmail: NEW_EMAIL } },
      { path: CHANGE, body: { newEmail: NEW_EMAIL, otp: NEW_CODE } },
    ]);
  });

  it('proves the second factor where the server asks for it, and the request then finishes by itself', async () => {
    server.user = { ...phoneUser(), twoFactorEnabled: true };
    server.secondFactorDue = true;
    mount();
    await typeAddress();
    await press('emailOtp.requestSubmit');
    await screen.findByText(text('mfa.stepUp.title'));
    expect(mails).toEqual([]);
    fireEvent.change(row().querySelector('input[autocomplete="one-time-code"]')!, { target: { value: '111111' } });
    await stage('new');
    expect(mails).toEqual([NEW_EMAIL]);
  });

  it('goes back to the address when the second factor is cancelled, with the address kept', async () => {
    server.user = { ...phoneUser(), twoFactorEnabled: true };
    server.secondFactorDue = true;
    mount();
    await typeAddress();
    await press('emailOtp.requestSubmit');
    await screen.findByText(text('mfa.stepUp.title'));
    fireEvent.click(within(row()).getByRole('button', { name: text('common.cancel') }));
    await stage('address');
    expect((await form()).querySelector<HTMLInputElement>('input[type="email"]')!.value).toBe(NEW_EMAIL);
    expect(within(row()).queryByRole('alert')).toBeNull();
    expect(mails).toEqual([]);
  });
});

describe('where the form does not show', () => {
  it('an unverified email keeps the step that verifies it', async () => {
    server.user = userRow({ emailVerified: false });
    mount();
    await screen.findByTestId('verify-code-send');
    expect(screen.queryByTestId('change-email')).toBeNull();
  });

  it.each([['says nothing of codes', {}], ['has it off', { emailChangeByCode: false }]])(
    'a server that %s keeps the change by link', async (_name, flag) => {
      withUserModel({ emailChangeByCode: undefined, ...flag });
      mount();
      const field = await screen.findByLabelText(text('userProfile.email.newLabel'));
      expect(screen.queryByTestId('change-email')).toBeNull();
      fireEvent.change(field, { target: { value: NEW_EMAIL } });
      fireEvent.click(screen.getByRole('button', { name: text('userProfile.email.submit') }));
      expect(await screen.findByText(text('userProfile.email.sent'))).toBeTruthy();
      expect(to('/change-email')).toHaveLength(1);
      expect(steps()).toEqual([]);
    });

  it('a server without the flag offers a user with no email nothing', async () => {
    withUserModel({ emailChangeByCode: undefined });
    server.user = phoneUser();
    mount();
    await screen.findByText(text('userProfile.email.unavailable'));
    expect(within(row()).queryByRole('button')).toBeNull();
  });

  it('a project that does not let users change it says so', async () => {
    withUserModel({ emailChange: false, emailChangeByCode: true });
    mount();
    await screen.findByTestId('email-change-disabled');
    expect(within(row()).queryByRole('button')).toBeNull();
  });
});

describe('every refusal has a true text in both languages', () => {
  const minutes = { en: 'Too many attempts. Try again in 45 minutes.', ar: catalogs.ar['serverError.RATE_LIMITED.retryIn'].replace('{duration}', new Intl.NumberFormat('ar', { style: 'unit', unit: 'minute', unitDisplay: 'long' }).format(45)) };
  const LIMITED = refusal(429, 'RATE_LIMITED', 'Too many codes sent for this account. Please try again later.', { retryAfterSeconds: 2700 });
  const MANAGED = refusal(403, 'EMAIL_MANAGED_BY_COMPANY', 'Your company manages this email address. Ask your administrator to change it.');
  const OFF: Refusal = { status: 404, body: { message: 'Email changes are disabled for this application.' } };
  const HELD = refusal(403, 'MFA_ENROLLMENT_REQUIRED', 'Finish setting up two-factor authentication before changing your email.');
  const SIGNED_OUT = refusal(401, 'UNAUTHORIZED', 'Sign in to continue.');
  const SPENT = refusal(403, 'TOO_MANY_ATTEMPTS', 'Too many attempts');
  type Case = [string, 'address' | 'current' | 'new' | 'resend', Refusal, MessageKey | typeof minutes];
  const cases: Case[] = [
    ['a stale session', 'address', NOT_FRESH, 'serverError.SESSION_NOT_FRESH'],
    ['a company', 'address', MANAGED, 'serverError.EMAIL_MANAGED_BY_COMPANY'],
    ['a limit on mails', 'address', LIMITED, minutes],
    ['changing switched off', 'address', OFF, 'userProfile.email.changeDisabled'],
    ['a second factor to set up', 'address', HELD, 'serverError.MFA_ENROLLMENT_REQUIRED'],
    ['a 401 beside a session that still answers', 'address', SIGNED_OUT, 'emailOtp.error.sendFailed'],
    ['a server fault', 'address', { status: 500 }, 'common.error.tryAgain'],
    ['no email any more', 'address', refusal(400, 'NO_CURRENT_EMAIL', 'This account has no email address to send a code to.'), 'userProfile.email.unavailable'],
    ['a wrong code', 'current', INVALID_OTP, 'serverError.INVALID_OTP'],
    ['a late code', 'current', refusal(400, 'OTP_EXPIRED', 'OTP expired'), 'serverError.OTP_EXPIRED'],
    ['a code out of guesses', 'current', SPENT, 'serverError.TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE'],
    ['too many wrong codes', 'current', LIMITED, minutes],
    ['a lock under the other code', 'current', refusal(429, 'TOO_MANY_ATTEMPTS', 'Too many attempts', { retryAfterSeconds: 2700 }), minutes],
    ['the same address', 'current', refusal(400, 'EMAIL_IS_THE_SAME', 'Email is the same'), 'serverError.EMAIL_IS_THE_SAME'],
    ['a company', 'current', MANAGED, 'serverError.EMAIL_MANAGED_BY_COMPANY'],
    ['a wrong, late or spent code', 'new', INVALID_OTP, 'serverError.INVALID_OTP'],
    ['an address taken meanwhile', 'new', refusal(400, 'EMAIL_ALREADY_IN_USE', 'Email already in use'), 'serverError.USER_ALREADY_EXISTS'],
    ['too many wrong codes', 'new', LIMITED, minutes],
    ['a company', 'new', MANAGED, 'serverError.EMAIL_MANAGED_BY_COMPANY'],
    ['a limit on mails', 'resend', LIMITED, minutes],
  ];
  it.each((['en', 'ar'] as const).flatMap((locale) => cases.map((entry) => [locale, ...entry] as const)))(
    '%s: %s at "%s"', async (locale, _name, at, refused, expected) => {
      mount(locale);
      if (at === 'address') {
        server.refuse[CURRENT] = refused;
        await typeAddress();
        await press('emailOtp.requestSubmit', locale);
      } else if (at === 'current') {
        await reachCurrent(locale);
        server.refuse[REQUEST] = refused;
        await typeCode(WRONG_CODE);
      } else {
        await reachNew(locale);
        server.refuse[at === 'new' ? CHANGE : REQUEST] = refused;
        if (at === 'new') await typeCode(WRONG_CODE);
        else await press('verifyPending.resendCode', locale);
      }
      expect(await alertText()).toBe(typeof expected === 'string' ? text(expected, locale) : expected[locale]);
      expect((await form()).dataset.stage).toBe(at === 'resend' ? 'new' : at);
      const message = String(refused.body?.message ?? 'Unauthorized');
      if (locale === 'ar') expect(row().textContent).not.toContain(message);
    });

  it('a code out of guesses is replaced by a new one, and the change goes on', async () => {
    mount();
    await reachCurrent();
    server.refuse[REQUEST] = SPENT;
    await typeCode(WRONG_CODE);
    await alertText();
    server.refuse = {};
    await press('verifyPending.resendCode');
    await waitFor(() => expect(within(row()).queryByRole('alert')).toBeNull());
    expect((await form()).querySelector<HTMLInputElement>('input[autocomplete="one-time-code"]')!.value).toBe('');
    await typeCode(CURRENT_CODE);
    await stage('new');
  });

  it.each<[Locale, 'code' | 'resend']>([['en', 'code'], ['ar', 'code'], ['en', 'resend'], ['ar', 'resend']])(
    '%s: after the fifteen minutes the %s starts the change again, with the address kept', async (locale, by) => {
      mount(locale);
      await reachNew(locale);
      server.proof = null;
      if (by === 'code') await typeCode(NEW_CODE);
      else await press('verifyPending.resendCode', locale);
      await stage('address');
      expect(await alertText()).toBe(text('serverError.EMAIL_CHANGE_PROOF_REQUIRED', locale));
      expect((await form()).querySelector<HTMLInputElement>('input[type="email"]')!.value).toBe(NEW_EMAIL);
      expect(server.user.email).toBe(EMAIL);
      // The proof outlives the five minutes of a new sign-in, so the text asks for one.
      server.signInIsOld = true;
      await press('emailOtp.requestSubmit', locale);
      await waitFor(async () => expect(await alertText()).toBe(text('serverError.SESSION_NOT_FRESH', locale)));
      server.signInIsOld = false;
      await reachNew(locale);
      await typeCode(NEW_CODE);
      await screen.findByTestId('email-changed');
    });

  it.each<Locale>(['en', 'ar'])('%s: an address the server refuses goes back to the address, to correct it', async (locale) => {
    mount(locale);
    await reachCurrent(locale);
    server.refuse[REQUEST] = refusal(400, 'INVALID_EMAIL', 'Invalid email');
    await typeCode(CURRENT_CODE);
    await stage('address');
    expect(await alertText()).toBe(text('serverError.INVALID_EMAIL', locale));
    expect((await form()).querySelector<HTMLInputElement>('input[type="email"]')!.value).toBe(NEW_EMAIL);
  });

  it.each<[Locale, 'address' | 'new']>([['en', 'address'], ['ar', 'address'], ['en', 'new'], ['ar', 'new']])(
    '%s: a session that ended elsewhere is signed out on the page, at "%s"', async (locale, at) => {
      mount(locale);
      if (at === 'new') await reachNew(locale);
      else await typeAddress();
      server.signedIn = false;
      server.refuse = { [CURRENT]: SIGNED_OUT, [CHANGE]: SIGNED_OUT };
      if (at === 'new') await typeCode(NEW_CODE);
      else await press('emailOtp.requestSubmit', locale);
      expect(await screen.findByText(text('userProfile.signedOut', locale))).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
    });

  it('a user with no email and a stale session is told to sign in again', async () => {
    server.user = phoneUser();
    server.refuse[REQUEST] = NOT_FRESH;
    mount();
    await typeAddress();
    await press('emailOtp.requestSubmit');
    expect(await alertText()).toBe(text('serverError.SESSION_NOT_FRESH'));
  });
});

describe('what the page holds', () => {
  it('a change whose answer was lost is found on the session, not called a failure', async () => {
    mount();
    await reachNew();
    server.loseAnswerOf = CHANGE;
    await typeCode(NEW_CODE);
    expect((await screen.findByTestId('email-changed')).textContent).toBe(filled('emailChange.done', NEW_EMAIL));
    expect(to(CHANGE)).toHaveLength(1);
  });

  it.each<['address' | 'current' | 'new', string]>([['address', CURRENT], ['current', REQUEST], ['new', CHANGE]])(
    'with no connection at "%s", the form stays where it is and says so', async (at, path) => {
      mount();
      if (at === 'address') await typeAddress();
      else await (at === 'current' ? reachCurrent() : reachNew());
      server.loseAnswerOf = path;
      server.sessionUnreachable = true;
      if (at === 'address') await press('emailOtp.requestSubmit');
      else await typeCode(at === 'current' ? CURRENT_CODE : WRONG_CODE);
      expect(await alertText()).toBe(text('serverError.FETCH_ERROR'));
      await settle();
      expect((await form()).dataset.stage).toBe(at);
      expect(row().querySelector('.ba-profile-row-meta')!.textContent).toBe(EMAIL);
      expect(screen.queryByText(text('userProfile.signedOut'))).toBeNull();
    });

  it('names the new address before the session is read again', async () => {
    mount();
    await reachNew();
    let release = () => {};
    server.sessionHeld = new Promise((resolve) => { release = resolve; });
    await typeCode(NEW_CODE);
    expect((await screen.findByTestId('email-changed')).textContent).toBe(filled('emailChange.done', NEW_EMAIL));
    expect(row().querySelector('.ba-profile-row-meta')!.textContent).toBe(EMAIL);
    release();
    await waitFor(() => expect(row().querySelector('.ba-profile-row-meta')!.textContent).toBe(NEW_EMAIL));
  });

  it('a lost answer to a change that did not happen is a failure', async () => {
    mount();
    await reachNew();
    server.loseAnswerOf = CHANGE;
    await typeCode(WRONG_CODE);
    expect(await alertText()).toBe(text('serverError.FETCH_ERROR'));
    expect(screen.queryByTestId('email-changed')).toBeNull();
  });

  it('keeps no address and no code in storage, a log or a URL', async () => {
    const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => undefined));
    mount();
    await reachNew();
    await typeCode(WRONG_CODE);
    await alertText();
    await typeCode(NEW_CODE);
    await screen.findByTestId('email-changed');
    const kept = JSON.stringify([
      { ...localStorage }, { ...sessionStorage }, window.location.href, document.cookie,
      calls.map(({ url }) => url), logged.flatMap((spy) => spy.mock.calls.map((args) => args.map(String))),
    ]);
    for (const secret of [NEW_EMAIL, encodeURIComponent(NEW_EMAIL), CURRENT_CODE, NEW_CODE, WRONG_CODE]) {
      expect(kept).not.toContain(secret);
    }
  });

  it('a sign-out in the middle clears it', async () => {
    mount();
    await reachNew();
    await act(async () => { await client.signOut(); });
    expect(await screen.findByText(text('userProfile.signedOut'))).toBeTruthy();
    server.signedIn = true;
    server.user = userRow({ id: 'user-1' });
    await act(async () => { await client.sessionStore.refresh(); });
    await stage('address');
    expect((await form()).querySelector<HTMLInputElement>('input[type="email"]')!.value).toBe('');
  });
});
