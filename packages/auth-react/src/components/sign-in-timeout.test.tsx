// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { catalogs, type MessageKey } from '@authowl/core/i18n';
import type { PhoneOtpChallengeData } from '@authowl/core';

/**
 * AO-316. A sign-in verify the client abandoned at its deadline was shown as
 * "That code is invalid or expired." while the server signed the user in. These
 * run the REAL message catalog and display policy (no i18n mock), because the
 * defect lived in that mapping: a mocked mapper would have hidden it.
 */

const mocks = vi.hoisted(() => ({
  preparePhoneOtp: vi.fn(),
  startPhoneOtp: vi.fn(),
  verifyPhoneOtp: vi.fn(),
  completePhoneOtp: vi.fn(),
  sendEmailOtp: vi.fn(),
  signInEmailOtp: vi.fn(),
  checkSignIn: vi.fn(),
  verifyEmailCode: vi.fn(),
  enableMfa: vi.fn(),
  verifyTotp: vi.fn(),
  verifyBackupCode: vi.fn(),
  sendMfaOtp: vi.fn(),
  verifyMfaOtp: vi.fn(),
  finishSignIn: vi.fn(async () => undefined),
  solvePhoneOtpChallenge: vi.fn(),
  locale: { current: 'en' },
  session: {
    current: { data: null, error: null, isPending: false } as {
      data: unknown;
      error: unknown;
      isPending: boolean;
    },
  },
}));

vi.mock('../provider', () => ({ useAuthOwlContext: () => ({ locale: mocks.locale.current }) }));
vi.mock('@authowl/core', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  createIdempotencyKey: () => 'idem-1',
  solvePhoneOtpChallenge: mocks.solvePhoneOtpChallenge,
}));
vi.mock('../hooks', () => ({
  useAuthClient: () => ({
    sessionStore: {
      subscribe: () => () => {},
      getSnapshot: () => mocks.session.current,
    },
    checkSignIn: mocks.checkSignIn,
  }),
  useEmailVerification: () => ({
    sendVerificationEmail: vi.fn(),
    sendVerificationCode: vi.fn(),
    verifyEmailCode: mocks.verifyEmailCode,
  }),
  usePublicConfig: () => ({
    config: { turnstileSiteKey: 'site-key', branding: { theme: 'light' }, legal: null },
    isLoading: false,
  }),
  useSignIn: () => ({
    preparePhoneOtp: mocks.preparePhoneOtp,
    startPhoneOtp: mocks.startPhoneOtp,
    verifyPhoneOtp: mocks.verifyPhoneOtp,
    completePhoneOtp: mocks.completePhoneOtp,
    sendEmailOtp: mocks.sendEmailOtp,
    signInEmailOtp: mocks.signInEmailOtp,
  }),
  useMFA: () => ({
    enable: mocks.enableMfa,
    verifyTotp: mocks.verifyTotp,
    verifyBackupCode: mocks.verifyBackupCode,
    sendOtp: mocks.sendMfaOtp,
    verifyOtp: mocks.verifyMfaOtp,
  }),
  useUser: () => ({ user: { id: 'user-1', twoFactorEnabled: false }, isLoaded: true }),
}));
vi.mock('./AuthChallenge', () => ({
  AUTH_CHALLENGE_ACTIONS: { passwordless: 'passwordless', verifyEmail: 'verify-email' },
  useAuthChallenge: () => ({ run: (_action: unknown, send: () => unknown) => send(), control: null }),
}));
vi.mock('./Turnstile', () => ({ Turnstile: () => null }));
vi.mock('./finish-sign-in', () => ({ finishSignIn: mocks.finishSignIn }));
vi.mock('./QrCode', () => ({ QrCode: () => null }));

import { PhoneOTP } from './PhoneOTP';
import { EmailOtpForm } from './EmailOtpForm';
import { VerificationPending } from './VerificationPending';
import { MFAEnrollment } from './MFAEnrollment';
import { MFAChallenge } from './MFAChallenge';

const en = (key: string) => catalogs.en[key as MessageKey];
/** What `@authowl/core` resolves when the 10 s deadline passes before an answer is read. */
const ABANDONED = {
  status: 0,
  statusText: 'TIMEOUT',
  code: 'REQUEST_TIMEOUT',
  message: 'The request timed out.',
};
const shieldChallenge: PhoneOtpChallengeData = {
  kind: 'akedly_shield_v1_2',
  connectionId: 'connection-1',
  challenge: 'a'.repeat(64),
  difficulty: 4,
  challengeToken: 'signed.challenge.token',
  challengeRequired: true,
  turnstile: { required: false, siteKey: null },
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => { resolve = settle; });
  return { promise, resolve };
}

async function enterPhoneCode() {
  render(<PhoneOTP onSignedIn={vi.fn()} />);
  const send = await screen.findByRole('button', { name: en('phoneOtp.sendSubmit') });
  await waitFor(() => expect((send as HTMLButtonElement).disabled).toBe(false));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '01000000000' } });
  fireEvent.click(send);
  await screen.findByTestId('phoneotp-code');
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '424242' } });
}

async function enterEmailCode() {
  render(<EmailOtpForm />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'mona@example.test' } });
  fireEvent.submit(screen.getByTestId('emailotp-email'));
  await screen.findByTestId('emailotp-code');
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '123456' } });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.locale.current = 'en';
  mocks.session.current = { data: null, error: null, isPending: false };
  mocks.preparePhoneOtp.mockResolvedValue({ data: shieldChallenge, error: null });
  mocks.solvePhoneOtpChallenge.mockResolvedValue({ challengeToken: 'proof', nonce: 1 });
  mocks.startPhoneOtp.mockResolvedValue({ data: { status: 'pending' }, error: null });
  mocks.sendEmailOtp.mockResolvedValue({ data: { success: true }, error: null });
});
afterEach(cleanup);

describe('phone OTP verify abandoned at the deadline (AO-316)', () => {
  it('says it could not confirm, re-checks the number, and proceeds as signed in when the server signed the user in', async () => {
    const recheck = deferred<'signed-in'>();
    mocks.checkSignIn.mockReturnValue(recheck.promise);
    mocks.verifyPhoneOtp.mockResolvedValue({ data: null, error: ABANDONED });

    await enterPhoneCode();

    // The unconfirmed state, while the session is re-checked.
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('We could not confirm the result. Checking whether you are signed in…');
    expect(mocks.checkSignIn).toHaveBeenCalledWith({ phoneNumber: '01000000000' });
    expect(mocks.finishSignIn).not.toHaveBeenCalled();

    recheck.resolve('signed-in');
    await waitFor(() => expect(mocks.finishSignIn).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('textbox').parentElement?.getAttribute('data-state')).toBe('success');
    expect(document.body.textContent).not.toContain(en('phoneOtp.error.invalidCode'));
  });

  it('points at the control that gets a new code when the server has no session for this browser', async () => {
    mocks.checkSignIn.mockResolvedValue('signed-out');
    mocks.verifyPhoneOtp.mockResolvedValue({ data: null, error: ABANDONED });

    await enterPhoneCode();

    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(
      'We could not confirm the result, and you are not signed in. Try again, or choose “Use a different phone number” to get a new code.',
    ));
    expect(document.body.textContent).not.toContain(en('phoneOtp.error.invalidCode'));
    expect(mocks.finishSignIn).not.toHaveBeenCalled();
    // Retry: the same code can be submitted again.
    expect(screen.getByRole('button', { name: en('phoneOtp.verifySubmit') })).toHaveProperty('disabled', false);
    // The control the copy names exists, and no button claims to send a code.
    expect(screen.queryByRole('button', { name: 'Request a new code' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: en('phoneOtp.changePhone') }));
    expect(await screen.findByTestId('phoneotp-phone')).toBeTruthy();
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('01000000000');
  });

  it.each([
    ['the re-check itself gets no answer'],
    ['the session belongs to another account'],
  ])('says only that it could not confirm when %s', async () => {
    // Core answers 'unknown' for both: no answer, or a session that is not this number's.
    mocks.checkSignIn.mockResolvedValue('unknown');
    mocks.verifyPhoneOtp.mockResolvedValue({ data: null, error: ABANDONED });

    await enterPhoneCode();

    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(
      'We could not confirm the result. Try again.',
    ));
    expect(mocks.finishSignIn).not.toHaveBeenCalled();
  });

  it('keeps the transport copy, and never re-checks, when the store had not settled at submit', async () => {
    mocks.session.current = { data: null, error: null, isPending: true };
    mocks.verifyPhoneOtp.mockResolvedValue({ data: null, error: ABANDONED });

    await enterPhoneCode();

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(en('serverError.REQUEST_TIMEOUT')));
    expect(mocks.checkSignIn).not.toHaveBeenCalled();
  });

  it.each([
    ['an unknown transport code', { status: 0, code: 'A_TRANSPORT_KIND_ADDED_LATER' }],
    ['a gateway 502', { status: 502, statusText: 'Bad Gateway' }],
  ])('never calls the code invalid after %s', async (_name, error) => {
    mocks.verifyPhoneOtp.mockResolvedValue({ data: null, error });

    await enterPhoneCode();

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(en('common.error.tryAgain')));
    expect(document.body.textContent).not.toContain(en('phoneOtp.error.invalidCode'));
  });

  it('still shows a definite refusal as a refusal, without a re-check', async () => {
    mocks.verifyPhoneOtp.mockResolvedValue({
      data: null,
      error: { status: 400, code: 'INVALID_PHONE_OTP', message: 'Invalid code' },
    });

    await enterPhoneCode();

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(en('serverError.INVALID_PHONE_OTP')));
    expect(mocks.checkSignIn).not.toHaveBeenCalled();
  });
});

describe('email OTP verify abandoned at the deadline (AO-316)', () => {
  it('re-checks the address and proceeds as signed in instead of calling the code invalid', async () => {
    mocks.checkSignIn.mockResolvedValue('signed-in');
    mocks.signInEmailOtp.mockResolvedValue({ data: null, error: ABANDONED });

    await enterEmailCode();

    await waitFor(() => expect(mocks.finishSignIn).toHaveBeenCalledTimes(1));
    expect(mocks.checkSignIn).toHaveBeenCalledWith({ email: 'mona@example.test' });
    expect(document.body.textContent).not.toContain(en('emailOtp.error.invalidCode'));
  });

  it('points at the control that gets a new code when the server has no session for this browser', async () => {
    mocks.checkSignIn.mockResolvedValue('signed-out');
    mocks.signInEmailOtp.mockResolvedValue({ data: null, error: ABANDONED });

    await enterEmailCode();

    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(
      'We could not confirm the result, and you are not signed in. Try again, or choose “Use a different email” to get a new code.',
    ));
    expect(screen.queryByRole('button', { name: 'Request a new code' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: en('emailOtp.changeEmail') }));
    expect(await screen.findByTestId('emailotp-email')).toBeTruthy();
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('mona@example.test');
  });
});

describe('email verification code abandoned at the deadline (AO-316)', () => {
  it('shows the transport copy and never re-checks, because verifying an email signs nobody in', async () => {
    mocks.checkSignIn.mockResolvedValue('signed-in');
    mocks.verifyEmailCode.mockResolvedValue({ data: null, error: ABANDONED });

    render(<VerificationPending email="mona@example.test" method="code" />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '123456' } });
    fireEvent.submit(screen.getByTestId('verify-code-pending'));

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(en('serverError.REQUEST_TIMEOUT')));
    expect(mocks.checkSignIn).not.toHaveBeenCalled();
    expect(screen.queryByTestId('verify-code-success')).toBeNull();
  });
});

/**
 * AO-421. A code form showed "That code is invalid or expired." for every
 * refusal, so a 401 that had nothing to do with the code, such as a refused
 * session delivery after the server spent the code, blamed the code. The
 * server's code refusals keep their own copy; anything else gets generic copy
 * that names the control for a new code, and stands without a re-check (AO-316).
 */
describe('a refusal that is not about the code (AO-421)', () => {
  /** The server's session-binding refusal, `{ code: 'UNAUTHORIZED', error: 'Unauthorized' }`, as core reads it. */
  const NOT_THE_CODE = [
    { transport: 'HTTP/1.1', error: { status: 401, statusText: 'Unauthorized', code: 'UNAUTHORIZED', message: 'Unauthorized' } },
    // HTTP/2 has no reason phrase, so the body's "Unauthorized" matches no status text.
    { transport: 'HTTP/2', error: { status: 401, statusText: '', code: 'UNAUTHORIZED', message: 'Unauthorized' } },
  ];
  const INVALID_OTP = { status: 400, statusText: 'Bad Request', code: 'INVALID_OTP', message: 'Invalid OTP' };

  async function enterVerificationCode() {
    render(<VerificationPending email="mona@example.test" method="code" />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '123456' } });
    fireEvent.submit(screen.getByTestId('verify-code-pending'));
  }

  async function enterTotpCode() {
    mocks.enableMfa.mockResolvedValue({
      data: { totpURI: 'otpauth://totp/test?secret=SECRET', backupCodes: ['backup-1'] },
      error: null,
    });
    render(<MFAEnrollment />);
    fireEvent.change(screen.getByLabelText(en('common.passwordLabel')), { target: { value: 'password' } });
    fireEvent.submit(screen.getByTestId('mfa-enroll-password'));
    await screen.findByTestId('mfa-enroll-verify');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '123456' } });
  }

  async function enterChallengeCode() {
    render(<MFAChallenge email="mona@example.test" />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '123456' } });
    fireEvent.submit(screen.getByTestId('mfa-challenge'));
  }

  const forms = [
    {
      form: 'phone OTP',
      verify: mocks.verifyPhoneOtp,
      enter: enterPhoneCode,
      refusal: { status: 400, statusText: 'Bad Request', code: 'INVALID_PHONE_OTP', message: 'Invalid code' },
      refused: en('serverError.INVALID_PHONE_OTP'),
      generic: 'We could not complete this request. Try again, or choose “Use a different phone number” to get a new code.',
    },
    {
      form: 'email OTP',
      verify: mocks.signInEmailOtp,
      enter: enterEmailCode,
      refusal: INVALID_OTP,
      refused: en('serverError.INVALID_OTP'),
      generic: 'We could not complete this request. Try again, or choose “Use a different email” to get a new code.',
    },
    {
      form: 'email verification code',
      verify: mocks.verifyEmailCode,
      enter: enterVerificationCode,
      refusal: INVALID_OTP,
      refused: en('serverError.INVALID_OTP'),
      generic: 'We could not complete this request. Try again, or choose “Send a new code” to get a new code.',
    },
    {
      form: 'TOTP enrolment',
      verify: mocks.verifyTotp,
      enter: enterTotpCode,
      // The engine refuses a wrong TOTP with a 401: about the code, so it keeps its copy.
      refusal: { status: 401, statusText: 'Unauthorized', code: 'INVALID_CODE', message: 'Invalid code' },
      refused: en('serverError.INVALID_CODE'),
      // An authenticator app shows the next code by itself: there is no control to name.
      generic: en('common.error.tryAgain'),
    },
    {
      form: 'second-factor challenge',
      verify: mocks.verifyTotp,
      enter: enterChallengeCode,
      refusal: { status: 401, statusText: 'Unauthorized', code: 'INVALID_CODE', message: 'Invalid code' },
      refused: en('mfa.challenge.error.invalidTotp'),
      generic: en('common.error.tryAgain'),
    },
  ];

  it.each(forms)('$form: the invalid-code refusal still shows the invalid-code copy', async ({ verify, enter, refusal, refused }) => {
    verify.mockResolvedValue({ data: null, error: refusal });

    await enter();

    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(refused));
    expect(mocks.checkSignIn).not.toHaveBeenCalled();
  });

  it.each(forms.flatMap((form) => NOT_THE_CODE.map((refusal) => ({ ...form, ...refusal }))))(
    '$form: a plain 401 over $transport shows the generic line, without a re-check',
    async ({ verify, enter, generic, error }) => {
      verify.mockResolvedValue({ data: null, error });

      await enter();

      await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(generic));
      expect(document.body.textContent).not.toMatch(/invalid|not valid|unauthorized/i);
      expect(mocks.checkSignIn).not.toHaveBeenCalled();
    },
  );
});

describe('an email code the server refused, on the sign-in form (AO-541)', () => {
  const OUT_OF_GUESSES = { status: 403, code: 'TOO_MANY_ATTEMPTS', message: 'Too many attempts' };
  const EXPIRED = { status: 400, code: 'OTP_EXPIRED', message: 'OTP expired' };
  const CLOSED = { status: 403, code: 'SIGNUP_NOT_ALLOWED', message: 'This application is not accepting new sign-ups.' };
  const DEAD = 'This code no longer works. Choose “Use a different email” to get a new one.';
  const DEAD_AR = 'لم يعد هذا الرمز صالحًا. اختر «استخدام بريد إلكتروني آخر» للحصول على رمز جديد.';

  it.each([
    ['out of guesses', 'en', OUT_OF_GUESSES, DEAD],
    ['out of guesses', 'ar', OUT_OF_GUESSES, DEAD_AR],
    ['expired', 'en', EXPIRED, DEAD],
    ['expired', 'ar', EXPIRED, DEAD_AR],
    ['a rate limit', 'en', { status: 429, code: 'TOO_MANY_ATTEMPTS' }, 'Too many attempts. Try again shortly.'],
    ['closed sign-ups', 'en', CLOSED, 'This app is not accepting new sign-ups.'],
    ['closed sign-ups', 'ar', CLOSED, 'لا يقبل هذا التطبيق تسجيلات جديدة.'],
  ])('%s, in %s, says what to do next', async (_name, locale, error, shown) => {
    mocks.locale.current = locale;
    mocks.signInEmailOtp.mockResolvedValue({ data: null, error });
    await enterEmailCode();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(shown));
  });
});
