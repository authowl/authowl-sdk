// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createAuthOwlClient,
  resolveConfig,
  type AuthActionResult,
  type SignInCheck,
} from '@authowl/core';

const mocks = vi.hoisted(() => ({
  pendingMfaEnrollment: false,
  needsMfaEnrollment: false,
  signedOut: false,
  sessionListeners: new Set<() => void>(),
  refetch: vi.fn(() => {
    mocks.pendingMfaEnrollment = false;
    mocks.needsMfaEnrollment = false;
    for (const listener of mocks.sessionListeners) listener();
  }),
  client: {
    handoff: undefined as Promise<boolean> | undefined,
    sessionStore: {
      subscribe: (listener: () => void) => {
        mocks.sessionListeners.add(listener);
        return () => { mocks.sessionListeners.delete(listener); };
      },
      getSnapshot: () => ({
        data: mocks.signedOut
          ? null
          : { user: { id: 'user_1' }, session: { id: 'session_1', pendingMfaEnrollment: mocks.pendingMfaEnrollment } },
        error: null,
        isPending: false,
      }),
    },
    checkSignIn: vi.fn(async (_account?: unknown): Promise<SignInCheck> => 'signed-in'),
  },
  config: {
    enabledMethods: ['email_otp', 'passkey'] as string[],
    socialProviders: [] as string[],
    legal: { required: false, version: 0 },
    mfaRequired: false,
    badge: false,
    signUp: { mode: 'open' },
    authentication: undefined as {
      email: { signUp: boolean; signIn: Array<'password' | 'magic_link' | 'email_otp'> };
      phone: { signUp: boolean; signIn: boolean };
      password: { signUp: boolean; add: boolean };
      passkey: { signIn: boolean; add: boolean };
      username: { collectOnSignUp: boolean; signIn: boolean };
    } | undefined,
    userModel: undefined as {
      requireEmail: boolean;
      firstLastName: boolean;
      emailChange: boolean;
      accountDeletion: boolean;
    } | undefined,
    emailVerification: undefined as {
      required: boolean;
      method: 'link' | 'code';
    } | undefined,
    mfa: undefined as {
      totp: boolean;
      required: boolean;
      backupCodes: boolean;
    } | undefined,
  },
  signUp: vi.fn(async (): Promise<AuthActionResult<{ sessionCreated: boolean }>> => ({
    data: { sessionCreated: true },
    error: null,
  })),
  sendEmailOtp: vi.fn(async () => ({ data: { success: true }, error: null })),
  signInEmailOtp: vi.fn(async () => ({
    data: {},
    error: null,
  })),
  addPasskey: vi.fn(async () => ({
    data: { id: 'passkey-1', name: 'Device' },
    error: null,
  })),
  signIn: vi.fn(async (): Promise<AuthActionResult<object>> => ({ data: { redirect: false, user: {} }, error: null })),
  signInSocial: vi.fn(async () => ({ data: { redirect: true }, error: null })),
  serverError: vi.fn((_error: unknown, fallback: string) => fallback),
  joinWaitlist: vi.fn(async () => ({ data: { accepted: true }, error: null })),
  sendVerificationCode: vi.fn(async () => ({ data: { success: true }, error: null })),
  verifyEmailCode: vi.fn(async () => ({ data: { status: true, user: {} }, error: null })),
  configError: false,
  retryPublicConfig: vi.fn(),
}));

vi.mock('../hooks', () => ({
  useAuthClient: () => ({
    ...mocks.client,
    getSession: async () => ({ data: { session: { pendingMfaEnrollment: mocks.pendingMfaEnrollment } }, error: null }),
  }),
  useSession: () => ({ refetch: mocks.refetch }),
  useUser: () => ({ needsMfaEnrollment: mocks.needsMfaEnrollment }),
  usePublicConfig: () => ({
    config: mocks.config,
    isLoading: false,
    isError: mocks.configError,
    retry: mocks.retryPublicConfig,
  }),
  useSignUp: () => ({ signUp: mocks.signUp }),
  useWaitlist: () => ({ join: mocks.joinWaitlist }),
  useSignIn: () => ({
    signIn: mocks.signIn,
    signInSocial: mocks.signInSocial,
    sendEmailOtp: mocks.sendEmailOtp,
    signInEmailOtp: mocks.signInEmailOtp,
  }),
  usePasskeys: () => ({ addPasskey: mocks.addPasskey }),
  useEmailVerification: () => ({
    sendVerificationEmail: vi.fn(),
    sendVerificationCode: mocks.sendVerificationCode,
    verifyEmailCode: mocks.verifyEmailCode,
  }),
}));

vi.mock('../provider', () => ({ useAuthOwlContext: () => ({ mobileSheet: false }) }));

vi.mock('../i18n', () => ({
  Bidi: ({ children }: { children: React.ReactNode }) => <bdi>{children}</bdi>,
  richMessage: (message: string) => message,
  useServerError: () => mocks.serverError,
  useLocale: () => 'en',
  useT: () => (key: string) => key,
}));

vi.mock('./MFAEnrollment', () => ({
  MFAEnrollment: ({ onEnrolled }: { onEnrolled: () => void }) => <button data-testid="mfa-enrollment" onClick={onEnrolled}>Enroll</button>,
}));

import { SignUp } from './SignUp';

describe('SignUp passwordless passkey flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.client.handoff = undefined;
    mocks.pendingMfaEnrollment = false;
    mocks.needsMfaEnrollment = false;
    mocks.signedOut = false;
    mocks.sessionListeners.clear();
    mocks.configError = false;
    mocks.signUp.mockResolvedValue({
      data: { sessionCreated: true },
      error: null,
    });
    Object.assign(mocks.config, {
      enabledMethods: ['email_otp', 'passkey'],
      socialProviders: [],
      legal: { required: false, version: 0 },
      mfaRequired: false,
      badge: false,
      signUp: { mode: 'open' },
      authentication: undefined,
      userModel: undefined,
      emailVerification: undefined,
      mfa: undefined,
      privacy: undefined,
    });
  });

  afterEach(cleanup);

  it.each(['password', 'passwordless'])('locks social sign-in during deferred %s signup', async (method) => {
    mocks.config.enabledMethods = method === 'password' ? ['password'] : ['email_otp'];
    mocks.config.socialProviders = ['google'];
    let finish!: () => void;
    if (method === 'password') {
      mocks.signUp.mockReturnValueOnce(new Promise((resolve) => {
        finish = () => resolve({ data: { sessionCreated: true }, error: null });
      }));
    } else {
      mocks.sendEmailOtp.mockReturnValueOnce(new Promise((resolve) => {
        finish = () => resolve({ data: { success: true }, error: null });
      }));
    }
    render(<SignUp />);
    fireEvent.change(screen.getByLabelText('common.emailLabel'), { target: { value: 'mona@example.test' } });
    if (method === 'password') {
      fireEvent.change(screen.getByLabelText('common.passwordLabel'), { target: { value: 'password-123' } });
    }
    fireEvent.submit(screen.getByRole('button', { name: method === 'password' ? 'signUp.submit' : 'signUp.passwordlessSubmit' }).closest('form')!);
    const social = screen.getByRole<HTMLButtonElement>('button', { name: 'social.signUpWith' });
    expect(social.disabled).toBe(true);
    fireEvent.click(social);
    expect(mocks.signInSocial).not.toHaveBeenCalled();
    finish();
    await waitFor(() => expect(social.disabled).toBe(false));
  });

  it.each(['password', 'passwordless'])('locks the %s signup submit during a pending social redirect', async (method) => {
    mocks.config.enabledMethods = method === 'password' ? ['password'] : ['email_otp'];
    mocks.config.socialProviders = ['google'];
    let finish!: () => void;
    mocks.signInSocial.mockReturnValueOnce(new Promise((resolve) => {
      finish = () => resolve({ data: { redirect: true }, error: null });
    }));
    render(<SignUp />);
    fireEvent.click(screen.getByRole('button', { name: 'social.signUpWith' }));
    const submit = screen.getByRole<HTMLButtonElement>('button', { name: method === 'password' ? 'signUp.submit' : 'signUp.passwordlessSubmit' });
    expect(submit.disabled).toBe(true);
    fireEvent.submit(submit.closest('form')!);
    expect(mocks.signUp).not.toHaveBeenCalled();
    expect(mocks.sendEmailOtp).not.toHaveBeenCalled();
    finish();
    await waitFor(() => expect(mocks.signInSocial).toHaveResolved());
    expect(submit.disabled).toBe(true);
  });

  it('returns social sign-in to the form before navigating to redirectTo', async () => {
    mocks.config.socialProviders = ['google'];
    render(<SignUp redirectTo="/dashboard" />);
    fireEvent.click(screen.getByRole('button', { name: 'social.signUpWith' }));
    await waitFor(() => expect(mocks.signInSocial).toHaveBeenCalledWith({
      provider: 'google', callbackURL: window.location.href, errorCallbackURL: window.location.href,
    }));
  });

  it('navigates to redirectTo only after a redeemed handoff completes', async () => {
    let redeem!: (value: boolean) => void;
    mocks.client.handoff = new Promise<boolean>((resolve) => { redeem = resolve; });
    const assign = vi.fn();
    const originalWindow = window;
    vi.stubGlobal('window', { ...originalWindow, addEventListener: originalWindow.addEventListener.bind(originalWindow), removeEventListener: originalWindow.removeEventListener.bind(originalWindow), document: originalWindow.document, location: { ...originalWindow.location, assign } });
    const onCompleted = vi.fn();
    try {
      const view = render(<React.StrictMode><SignUp redirectTo="/dashboard" onSignedUp={onCompleted} /></React.StrictMode>);
      expect(assign).not.toHaveBeenCalled();
      expect(onCompleted).not.toHaveBeenCalled();
      redeem(true);
      await waitFor(() => expect(assign).toHaveBeenCalledWith('/dashboard'));
      expect(onCompleted).toHaveBeenCalledOnce();
      expect(assign).toHaveBeenCalledOnce();
      view.unmount();
      render(<SignUp redirectTo="/dashboard" onSignedUp={onCompleted} />);
      await Promise.resolve();
      expect(onCompleted).toHaveBeenCalledOnce();
      expect(assign).toHaveBeenCalledOnce();
    } finally {
      mocks.client.handoff = undefined;
      vi.unstubAllGlobals();
    }
  });

  it('keeps the form usable with an error when handoff projection fails', async () => {
    mocks.config.enabledMethods = ['password'];
    mocks.client.handoff = Promise.resolve(false);
    const completed = vi.fn();
    render(<SignUp redirectTo="/dashboard" onSignedUp={completed} />);
    await waitFor(() => expect(screen.getByText('signUp.error.failed')).toBeTruthy());
    expect(screen.getByLabelText('common.passwordLabel')).toBeTruthy();
    expect(completed).not.toHaveBeenCalled();
  });

  it('finishes a redeemed handoff after required MFA enrollment, once', async () => {
    mocks.pendingMfaEnrollment = true;
    mocks.needsMfaEnrollment = true;
    mocks.client.handoff = Promise.resolve(true);
    const assign = vi.fn();
    const originalWindow = window;
    vi.stubGlobal('window', { ...originalWindow, addEventListener: originalWindow.addEventListener.bind(originalWindow), removeEventListener: originalWindow.removeEventListener.bind(originalWindow), document: originalWindow.document, location: { ...originalWindow.location, assign } });
    const completed = vi.fn();
    try {
      const view = render(<React.StrictMode><SignUp redirectTo="/dashboard" onSignedUp={completed} /></React.StrictMode>);
      await waitFor(() => expect(screen.getByTestId('mfa-enrollment')).toBeTruthy());
      expect(assign).not.toHaveBeenCalled();
      expect(completed).not.toHaveBeenCalled();
      fireEvent.click(screen.getByTestId('mfa-enrollment'));
      view.unmount();
      await waitFor(() => expect(assign).toHaveBeenCalledWith('/dashboard'));
      expect(completed).toHaveBeenCalledOnce();
      render(<SignUp redirectTo="/dashboard" onSignedUp={completed} />);
      await Promise.resolve();
      expect(completed).toHaveBeenCalledOnce();
      expect(assign).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('refuses to render a guessed sign-up flow when public config is unavailable', () => {
    mocks.configError = true;
    render(<SignUp />);

    expect(screen.getByTestId('authowl-config-error')).toBeTruthy();
    expect(screen.queryByTestId('signup-form')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'publicConfig.retry' }));
    expect(mocks.retryPublicConfig).toHaveBeenCalledOnce();
  });

  it('proves the email, creates the passwordless session, and enrolls a passkey', async () => {
    const onSignedUp = vi.fn();
    render(<SignUp onSignedUp={onSignedUp} />);

    fireEvent.change(screen.getByLabelText('common.emailLabel'), {
      target: { value: 'mona@example.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'signUp.passwordlessSubmit' }));
    await waitFor(() =>
      expect(mocks.sendEmailOtp).toHaveBeenCalledWith({
        email: 'mona@example.test',
        type: 'sign-in',
      }, undefined),
    );

    const codeStep = await screen.findByTestId('emailotp-code');
    expect(screen.getByTestId('signup-emailotp-code').getAttribute('role')).toBeNull();
    expect(screen.getByRole('status')).toBe(screen.getByText('emailOtp.codeLabel'));
    expect(screen.getByRole('status').tagName).toBe('P');
    fireEvent.change(codeStep.querySelector('input')!, {
      target: { value: '123456' },
    });
    await waitFor(() =>
      expect(mocks.signInEmailOtp).toHaveBeenCalledWith({
        email: 'mona@example.test',
        otp: '123456',
      }),
    );

    const offer = await screen.findByTestId('signup-passkey-step');
    const heading = screen.getByRole('heading', { name: 'signUp.passkeyTitle' });
    expect(document.activeElement).toBe(heading);
    expect(heading.tabIndex).toBe(-1);
    expect(heading.closest('[role=status]')).toBeNull();
    expect(offer.getAttribute('role')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'signUp.passkeySubmit' }));
    await waitFor(() => expect(mocks.addPasskey).toHaveBeenCalledTimes(1));
    expect(onSignedUp).toHaveBeenCalledTimes(1);
  });

  it('keeps Change email enabled while verifying a code', async () => {
    let finish!: (value: Awaited<ReturnType<typeof mocks.signInEmailOtp>>) => void;
    mocks.signInEmailOtp.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    render(<SignUp />);
    fireEvent.change(screen.getByLabelText('common.emailLabel'), { target: { value: 'mona@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'signUp.passwordlessSubmit' }));
    await screen.findByTestId('emailotp-code');
    fireEvent.change(screen.getByLabelText('emailOtp.codeLabel'), { target: { value: '123456' } });
    fireEvent.submit(screen.getByTestId('emailotp-code'));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'common.verifying' }).disabled).toBe(true);
    const change = screen.getByRole<HTMLButtonElement>('button', { name: 'emailOtp.changeEmail' });
    expect(change.disabled).toBe(false);
    fireEvent.click(change);
    expect(document.activeElement).toBe(screen.getByLabelText('common.emailLabel'));
    finish({ data: {}, error: null });
    await waitFor(() => expect(mocks.signInEmailOtp).toHaveResolved());
  });

  it('offers the same passkey completion after password registration', async () => {
    mocks.config.enabledMethods = ['password', 'passkey'];
    render(<SignUp />);

    fireEvent.change(screen.getByLabelText('signUp.nameLabel'), {
      target: { value: 'Mona Hassan' },
    });
    fireEvent.change(screen.getByLabelText('common.emailLabel'), {
      target: { value: 'mona@example.test' },
    });
    fireEvent.change(screen.getByLabelText('common.passwordLabel'), {
      target: { value: 'correct horse battery staple' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'signUp.submit' }));

    await waitFor(() =>
      expect(mocks.signUp).toHaveBeenCalledWith({
        email: 'mona@example.test',
        password: 'correct horse battery staple',
        name: 'Mona Hassan',
        callbackURL: undefined,
        consentVersion: undefined,
      }, undefined),
    );
    expect(await screen.findByTestId('signup-passkey-step')).toBeTruthy();
  });

  it('submits exact bilingual notice versions and explicit purpose choices', async () => {
    Object.assign(mocks.config, {
      enabledMethods: ['password'],
      privacy: {
        notices: [{
          noticeId: '11111111-1111-4111-8111-111111111111',
          noticeVersionId: '22222222-2222-4222-8222-222222222222',
          code: 'signup_notice',
          version: 1,
          title: { en: 'Privacy notice', ar: 'إشعار الخصوصية' },
          body: { en: 'How data is used.', ar: 'كيفية استخدام البيانات.' },
          digest: { en: 'a'.repeat(64), ar: 'b'.repeat(64) },
          activityCodes: ['research'],
          purposeCodes: ['research'],
          effectiveFrom: '2026-08-27T10:00:00.000Z',
        }],
        consentPurposes: [{
          purposeId: '33333333-3333-4333-8333-333333333333',
          purposeVersionId: '44444444-4444-4444-8444-444444444444',
          code: 'research',
          version: 1,
          title: { en: 'Product research', ar: 'أبحاث المنتج' },
          description: { en: 'Optional research.', ar: 'أبحاث اختيارية.' },
          digest: { en: 'c'.repeat(64), ar: 'd'.repeat(64) },
          activityCodes: ['research'],
          dataCategories: ['usage'],
        }],
      },
    });
    render(<SignUp />);

    fireEvent.click(screen.getByRole('checkbox', { name: /Product research/ }));
    fireEvent.change(screen.getByLabelText('signUp.nameLabel'), { target: { value: 'Mona' } });
    fireEvent.change(screen.getByLabelText('common.emailLabel'), { target: { value: 'mona@example.test' } });
    fireEvent.change(screen.getByLabelText('common.passwordLabel'), { target: { value: 'correct horse battery staple' } });
    fireEvent.click(screen.getByRole('button', { name: 'signUp.submit' }));

    await waitFor(() => expect(mocks.signUp).toHaveBeenCalledWith(
      expect.objectContaining({
        privacyEvidence: expect.objectContaining({
          locale: 'en',
          correlationId: expect.stringMatching(/^[0-9a-f-]{36}$/),
          noticeVersionIds: ['22222222-2222-4222-8222-222222222222'],
          consentDecisions: [expect.objectContaining({
            purposeCode: 'research',
            decision: 'granted',
          })],
        }),
      }),
      undefined,
    ));
  });

  /**
   * The REAL core check, answering from a server whose session is
   * `sessionEmail`'s: the account comparison is the thing under test.
   */
  function serverSessionFor(sessionEmail: string) {
    const timestamp = '2026-12-19T08:00:00.000Z';
    const client = createAuthOwlClient(resolveConfig({
      publishableKey: 'pk_live_11111111-1111-1111-1111-111111111111_abcdefghij0123456789',
      apiUrl: 'https://auth.example.com',
      fetch: async (input) => Response.json(String(input).includes('/get-session')
        ? {
            session: { id: 'session-new', userId: 'user-new', expiresAt: timestamp },
            user: { id: 'user-new', email: sessionEmail, emailVerified: true, createdAt: timestamp, updatedAt: timestamp },
          }
        : null),
    }));
    mocks.client.checkSignIn.mockImplementation((account) => client.checkSignIn(account as never));
  }

  async function submitUnansweredSignUp(typedEmail: string) {
    mocks.config.enabledMethods = ['password', 'passkey'];
    mocks.signedOut = true;
    mocks.signUp.mockResolvedValue({
      data: null,
      error: { status: 0, code: 'REQUEST_TIMEOUT', message: 'The request timed out.' },
    });
    const onSignedUp = vi.fn();
    render(<SignUp onSignedUp={onSignedUp} />);
    fireEvent.change(screen.getByLabelText('signUp.nameLabel'), { target: { value: 'Mona Hassan' } });
    fireEvent.change(screen.getByLabelText('common.emailLabel'), { target: { value: typedEmail } });
    fireEvent.change(screen.getByLabelText('common.passwordLabel'), {
      target: { value: 'correct horse battery staple' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'signUp.submit' }));
    return onSignedUp;
  }

  it('continues as a created session when an unanswered sign-up did sign this email in (AO-316)', async () => {
    serverSessionFor('mona@example.test');
    await submitUnansweredSignUp('Mona@Example.test');

    // The same step a sign-up that answered `sessionCreated: true` reaches.
    expect(await screen.findByTestId('signup-passkey-step')).toBeTruthy();
    expect(mocks.client.checkSignIn).toHaveBeenCalledWith({ email: 'Mona@Example.test' });
  });

  it('never continues, or offers a passkey, on a session that belongs to another account (AO-316)', async () => {
    serverSessionFor('someone-else@example.test');
    const onSignedUp = await submitUnansweredSignUp('mona@example.test');

    await waitFor(() => expect(mocks.client.checkSignIn).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('signUp.error.failed'));
    expect(mocks.serverError).toHaveBeenLastCalledWith(
      expect.objectContaining({ code: 'SIGN_IN_UNCONFIRMED' }),
      'signUp.error.failed',
    );
    expect(screen.queryByTestId('signup-passkey-step')).toBeNull();
    expect(onSignedUp).not.toHaveBeenCalled();
  });

  it('shows verification pending when signup succeeds without creating a session', async () => {
    mocks.config.enabledMethods = ['password'];
    mocks.signUp.mockResolvedValue({
      data: { sessionCreated: false },
      error: null,
    });
    render(<SignUp />);

    fireEvent.change(screen.getByLabelText('signUp.nameLabel'), {
      target: { value: 'Mona Hassan' },
    });
    fireEvent.change(screen.getByLabelText('common.emailLabel'), {
      target: { value: 'verify@example.test' },
    });
    fireEvent.change(screen.getByLabelText('common.passwordLabel'), {
      target: { value: 'correct horse battery staple' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'signUp.submit' }));

    const verification = await screen.findByTestId('signup-verify-pending');
    expect(verification.getAttribute('role')).toBeNull();
    expect(screen.getByRole('status')).toBe(screen.getByText('verifyPending.body'));
    expect(screen.getByRole('status').tagName).toBe('P');
  });

  it('lets the user finish when the passkey ceremony is skipped', async () => {
    const onSignedUp = vi.fn();
    render(<SignUp onSignedUp={onSignedUp} />);
    fireEvent.change(screen.getByLabelText('common.emailLabel'), {
      target: { value: 'skip@example.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'signUp.passwordlessSubmit' }));
    await screen.findByTestId('emailotp-code');
    const codeStep = screen.getByTestId('emailotp-code');
    fireEvent.change(codeStep.querySelector('input')!, {
      target: { value: '654321' },
    });
    await screen.findByTestId('signup-passkey-step');

    fireEvent.click(screen.getByRole('button', { name: 'signUp.passkeySkip' }));
    expect(mocks.addPasskey).not.toHaveBeenCalled();
    expect(onSignedUp).toHaveBeenCalledTimes(1);
  });

  it('does not offer passwordless account creation under legal or required-MFA gates', () => {
    mocks.config.legal = { required: true, version: 1 };
    const { rerender } = render(<SignUp />);
    expect(screen.queryByTestId('signup-emailotp-request')).toBeNull();

    mocks.config.legal = { required: false, version: 0 };
    mocks.config.mfaRequired = true;
    rerender(<SignUp />);
    expect(screen.queryByTestId('signup-emailotp-request')).toBeNull();
  });

  it('keeps branded legal consent beside the submit action', () => {
    Object.assign(mocks.config, {
      enabledMethods: ['password'],
      legal: {
        required: true,
        version: 7,
        termsUrl: 'https://example.test/terms',
        privacyUrl: 'https://example.test/privacy',
      },
    });
    render(<SignUp />);

    const form = screen.getByTestId('signup-form').querySelector('form');
    const consent = screen.getByTestId('signup-consent');
    const checkbox = consent.querySelector('input[type="checkbox"]');
    const submit = screen.getByRole('button', { name: 'signUp.submit' });

    expect(form).not.toBeNull();
    expect(consent.parentElement).toBe(form);
    expect(checkbox?.classList.contains('ba-checkbox')).toBe(true);
    expect(consent.querySelector('.ba-checkbox-visual')).not.toBeNull();
    expect(consent.compareDocumentPosition(submit) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });

  it('replaces every account-creation method with waitlist enrollment', async () => {
    mocks.config.signUp = { mode: 'waitlist' };
    render(<SignUp />);

    expect(screen.queryByTestId('signup-form')).toBeNull();
    expect(screen.getByTestId('waitlist-form')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('common.emailLabel'), {
      target: { value: 'wait@example.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'waitlist.submit' }));

    await waitFor(() => expect(mocks.joinWaitlist).toHaveBeenCalledWith(
      { email: 'wait@example.test' },
      undefined,
    ));
    expect(await screen.findByTestId('waitlist-accepted')).toBeTruthy();
    expect(mocks.signUp).not.toHaveBeenCalled();
    expect(mocks.sendEmailOtp).not.toHaveBeenCalled();
  });

  it('collects only the username and structured names enabled by project policy', async () => {
    Object.assign(mocks.config, {
      enabledMethods: ['password', 'passkey'],
      authentication: {
        email: { signUp: true, signIn: ['password'] },
        phone: { signUp: false, signIn: false },
        password: { signUp: true, add: true },
        passkey: { signIn: true, add: false },
        username: { collectOnSignUp: true, signIn: true },
      },
      userModel: {
        requireEmail: true,
        firstLastName: true,
        emailChange: false,
        accountDeletion: false,
      },
    });
    render(<SignUp />);

    fireEvent.change(screen.getByLabelText('signUp.firstNameLabel'), {
      target: { value: 'Mona' },
    });
    fireEvent.change(screen.getByLabelText('signUp.lastNameLabel'), {
      target: { value: 'Ali' },
    });
    fireEvent.change(screen.getByLabelText('common.usernameLabel'), {
      target: { value: 'Mona_1' },
    });
    fireEvent.change(screen.getByLabelText('common.emailLabel'), {
      target: { value: 'mona@example.test' },
    });
    fireEvent.change(screen.getByLabelText('common.passwordLabel'), {
      target: { value: 'correct horse battery staple' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'signUp.submit' }));

    await waitFor(() => expect(mocks.signUp).toHaveBeenCalledWith({
      email: 'mona@example.test',
      password: 'correct horse battery staple',
      name: 'Mona Ali',
      username: 'Mona_1',
      firstName: 'Mona',
      lastName: 'Ali',
      callbackURL: undefined,
      consentVersion: undefined,
    }, undefined));
    expect(screen.queryByTestId('signup-passkey-step')).toBeNull();
  });

  async function verifyByCode(onSignedUp: () => void) {
    const typed = ['typed', 'at', 'sign-up'].join('-');
    Object.assign(mocks.config, {
      enabledMethods: ['password'],
      authentication: {
        email: { signUp: true, signIn: ['password'] },
        phone: { signUp: false, signIn: false },
        password: { signUp: true, add: true },
        passkey: { signIn: false, add: false },
        username: { collectOnSignUp: false, signIn: false },
      },
      emailVerification: { required: true, method: 'code' },
    });
    mocks.signUp.mockResolvedValueOnce({
      data: { sessionCreated: false },
      error: null,
    });
    render(<SignUp onSignedUp={onSignedUp} />);

    fireEvent.change(screen.getByLabelText('common.emailLabel'), {
      target: { value: 'verify@example.test' },
    });
    fireEvent.change(screen.getByLabelText('common.passwordLabel'), {
      target: { value: typed },
    });
    fireEvent.click(screen.getByRole('button', { name: 'signUp.submit' }));

    const pending = await screen.findByTestId('verify-code-pending');
    fireEvent.change(screen.getByLabelText('verifyPending.codeLabel'), {
      target: { value: '123456' },
    });
    fireEvent.submit(pending);
    return typed;
  }

  it('completes required code verification, then signs in with the password just typed', async () => {
    const onSignedUp = vi.fn();
    const password = await verifyByCode(onSignedUp);

    await waitFor(() => expect(mocks.verifyEmailCode).toHaveBeenCalledWith({
      email: 'verify@example.test',
      otp: '123456',
      password,
    }));
    await waitFor(() => expect(onSignedUp).toHaveBeenCalledTimes(1));
    expect(mocks.signIn).toHaveBeenCalledWith({ email: 'verify@example.test', password }, undefined);
    expect(mocks.signInEmailOtp).not.toHaveBeenCalled();
  });

  it('waits for required two-factor enrolment before it reports the verified sign-up', async () => {
    mocks.signIn.mockImplementationOnce(async () => {
      mocks.pendingMfaEnrollment = true;
      mocks.needsMfaEnrollment = true;
      return { data: { redirect: false, user: {} }, error: null };
    });
    const onSignedUp = vi.fn();
    await verifyByCode(onSignedUp);
    const enroll = await screen.findByTestId('mfa-enrollment');
    expect(onSignedUp).not.toHaveBeenCalled();
    fireEvent.click(enroll);
    await waitFor(() => expect(onSignedUp).toHaveBeenCalledTimes(1));
  });
});
