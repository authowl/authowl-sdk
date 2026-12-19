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
  recoverSignIn: vi.fn(),
  finishSignIn: vi.fn(async () => undefined),
  solvePhoneOtpChallenge: vi.fn(),
  session: { current: null as { session: { id: string } } | null },
}));

vi.mock('../provider', () => ({ useAuthOwlContext: () => ({ locale: 'en' }) }));
vi.mock('@authowl/core', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  createIdempotencyKey: () => 'idem-1',
  solvePhoneOtpChallenge: mocks.solvePhoneOtpChallenge,
}));
vi.mock('../hooks', () => ({
  useAuthClient: () => ({
    sessionStore: {
      subscribe: () => () => {},
      getSnapshot: () => ({ data: mocks.session.current }),
    },
    recoverSignIn: mocks.recoverSignIn,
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
}));
vi.mock('./AuthChallenge', () => ({
  AUTH_CHALLENGE_ACTIONS: { passwordless: 'passwordless' },
  useAuthChallenge: () => ({ run: (_action: unknown, send: () => unknown) => send(), control: null }),
}));
vi.mock('./Turnstile', () => ({ Turnstile: () => null }));
vi.mock('./finish-sign-in', () => ({ finishSignIn: mocks.finishSignIn }));

import { PhoneOTP } from './PhoneOTP';
import { EmailOtpForm } from './EmailOtpForm';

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
  mocks.session.current = null;
  mocks.preparePhoneOtp.mockResolvedValue({ data: shieldChallenge, error: null });
  mocks.solvePhoneOtpChallenge.mockResolvedValue({ challengeToken: 'proof', nonce: 1 });
  mocks.startPhoneOtp.mockResolvedValue({ data: { status: 'pending' }, error: null });
  mocks.sendEmailOtp.mockResolvedValue({ data: { success: true }, error: null });
});
afterEach(cleanup);

describe('phone OTP verify abandoned at the deadline (AO-316)', () => {
  it('says it timed out, re-checks the session, and proceeds as signed in when the server signed the user in', async () => {
    const recheck = deferred<'signed-in'>();
    mocks.recoverSignIn.mockReturnValue(recheck.promise);
    mocks.verifyPhoneOtp.mockResolvedValue({ data: null, error: ABANDONED });

    await enterPhoneCode();

    // The timed-out state, while the session is re-checked.
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(en('signIn.timeout.checking'));
    expect(mocks.recoverSignIn).toHaveBeenCalledWith();
    expect(mocks.finishSignIn).not.toHaveBeenCalled();

    recheck.resolve('signed-in');
    await waitFor(() => expect(mocks.finishSignIn).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('textbox').parentElement?.getAttribute('data-state')).toBe('success');
    expect(document.body.textContent).not.toContain(en('phoneOtp.error.invalidCode'));
  });

  it('offers a retry and a new code, with honest copy, when the server has no session for this browser', async () => {
    mocks.recoverSignIn.mockResolvedValue('signed-out');
    mocks.verifyPhoneOtp.mockResolvedValue({ data: null, error: ABANDONED });

    await enterPhoneCode();

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(en('signIn.timeout.codeNotConfirmed')));
    expect(document.body.textContent).not.toContain(en('phoneOtp.error.invalidCode'));
    expect(mocks.finishSignIn).not.toHaveBeenCalled();
    // Retry: the same code can be submitted again.
    expect(screen.getByRole('button', { name: en('phoneOtp.verifySubmit') })).toHaveProperty('disabled', false);
    // New code: back to the send step, with the number kept.
    fireEvent.click(screen.getByRole('button', { name: en('signIn.timeout.requestNewCode') }));
    expect(await screen.findByTestId('phoneotp-phone')).toBeTruthy();
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('01000000000');
  });

  it('keeps the honest timeout copy when the re-check itself gets no answer', async () => {
    mocks.recoverSignIn.mockResolvedValue('unknown');
    mocks.verifyPhoneOtp.mockResolvedValue({ data: null, error: ABANDONED });

    await enterPhoneCode();

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(en('serverError.REQUEST_TIMEOUT')));
    expect(mocks.finishSignIn).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: en('signIn.timeout.requestNewCode') })).toBeTruthy();
  });

  it('still shows a definite refusal as a refusal, without a re-check', async () => {
    mocks.verifyPhoneOtp.mockResolvedValue({
      data: null,
      error: { status: 400, code: 'INVALID_PHONE_OTP', message: 'Invalid code' },
    });

    await enterPhoneCode();

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(en('serverError.INVALID_PHONE_OTP')));
    expect(mocks.recoverSignIn).not.toHaveBeenCalled();
    // The literal copy, so this guard reads the same before the key existed.
    expect(screen.queryByRole('button', { name: 'Request a new code' })).toBeNull();
  });
});

describe('email OTP verify abandoned at the deadline (AO-316)', () => {
  it('re-checks the session and proceeds as signed in instead of calling the code invalid', async () => {
    mocks.recoverSignIn.mockResolvedValue('signed-in');
    mocks.signInEmailOtp.mockResolvedValue({ data: null, error: ABANDONED });

    await enterEmailCode();

    await waitFor(() => expect(mocks.finishSignIn).toHaveBeenCalledTimes(1));
    expect(mocks.recoverSignIn).toHaveBeenCalledWith();
    expect(document.body.textContent).not.toContain(en('emailOtp.error.invalidCode'));
  });

  it('offers a new code when the server has no session for this browser', async () => {
    mocks.recoverSignIn.mockResolvedValue('signed-out');
    mocks.signInEmailOtp.mockResolvedValue({ data: null, error: ABANDONED });

    await enterEmailCode();

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(en('signIn.timeout.codeNotConfirmed')));
    fireEvent.click(screen.getByRole('button', { name: en('signIn.timeout.requestNewCode') }));
    expect(await screen.findByTestId('emailotp-email')).toBeTruthy();
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('mona@example.test');
  });
});
