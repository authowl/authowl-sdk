// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { signUpEmail, sendOtp, signInEmailOtp, signInSocial, checkSignIn, publicConfig, locale } = vi.hoisted(() => ({
  signUpEmail: vi.fn(),
  sendOtp: vi.fn(),
  signInEmailOtp: vi.fn(),
  signInSocial: vi.fn(),
  checkSignIn: vi.fn(),
  locale: { value: 'en' },
  publicConfig: {
    value: {
      enabledMethods: ['password'],
      authentication: {
        email: { signUp: true, signIn: ['password'] },
        phone: { signUp: false, signIn: false },
        password: { signUp: true, add: true, minLength: 8, maxLength: 128 },
        passkey: { signIn: false, add: false },
        username: { collectOnSignUp: false, signIn: false },
      },
      legal: { required: false, version: 0 },
    } as Record<string, unknown>,
  },
}));

vi.mock('../provider', () => ({
  useAuthOwlClient: () => ({
    signUp: { email: signUpEmail },
    emailOtp: { sendVerificationOtp: sendOtp },
    signIn: { emailOtp: signInEmailOtp, social: signInSocial },
    sessionStore: { getSnapshot: () => ({ data: null, error: null, isPending: false }) },
    checkSignIn,
  }),
  usePublicConfig: () => ({ data: publicConfig.value, isLoading: false, error: null }),
  useAuthOwlLocale: () => locale.value,
}));

import { EmailOtpForm } from './EmailOtpForm';
import { SignUp } from './SignUp';
import { SocialButtons, type SocialProvider } from './SocialButtons';
import { createStyles, darkTheme, defaultTheme } from './theme';

const byId = (id: string) => screen.getByTestId(id) as HTMLElement;
const input = (id: string) => byId(id) as HTMLInputElement;
const button = (id: string) => byId(id) as HTMLButtonElement;
const type = (id: string, value: string) =>
  fireEvent.change(input(id), { target: { value } });

afterEach(() => {
  cleanup();
  locale.value = 'en';
});

describe('<SignUp />', () => {
  beforeEach(() => {
    signUpEmail.mockReset();
    checkSignIn.mockReset();
    publicConfig.value = {
      enabledMethods: ['password'],
      authentication: {
        email: { signUp: true, signIn: ['password'] },
        phone: { signUp: false, signIn: false },
        password: { signUp: true, add: true, minLength: 8, maxLength: 128 },
        passkey: { signIn: false, add: false },
        username: { collectOnSignUp: false, signIn: false },
      },
      legal: { required: false, version: 0 },
    };
  });

  it('requires a display name, which the server does not accept as empty', () => {
    render(<SignUp />);
    type('authowl-signup-email', 'mona@example.test');
    type('authowl-signup-password', 'correct horse');
    expect(button('authowl-signup-submit').disabled).toBe(true);

    type('authowl-signup-name', 'Mona');
    expect(button('authowl-signup-submit').disabled).toBe(false);
  });

  it('joins first and last name into the display name the server requires', async () => {
    signUpEmail.mockResolvedValue({ data: { sessionCreated: true }, error: null });
    render(<SignUp structuredName />);
    type('authowl-signup-first-name', 'Mona');
    type('authowl-signup-last-name', 'Ali');
    type('authowl-signup-email', 'mona@example.test');
    type('authowl-signup-password', 'correct horse');
    fireEvent.click(button('authowl-signup-submit'));

    await waitFor(() => expect(signUpEmail).toHaveBeenCalledWith({
      email: 'mona@example.test',
      password: 'correct horse',
      name: 'Mona Ali',
      firstName: 'Mona',
      lastName: 'Ali',
    }));
  });

  it('reports a session an unanswered sign-up did create, instead of a failure (AO-316)', async () => {
    signUpEmail.mockResolvedValue({
      data: null,
      error: { status: 0, code: 'REQUEST_TIMEOUT', message: 'The request timed out.' },
    });
    checkSignIn.mockResolvedValue('signed-in');
    const onSignedUp = vi.fn();
    render(<SignUp onSignedUp={onSignedUp} />);
    type('authowl-signup-name', 'Mona');
    type('authowl-signup-email', 'mona@example.test');
    type('authowl-signup-password', 'correct horse');
    fireEvent.click(button('authowl-signup-submit'));

    await waitFor(() => expect(onSignedUp).toHaveBeenCalledWith({ sessionCreated: true }));
    expect(checkSignIn).toHaveBeenCalledWith({ email: 'mona@example.test' });
    expect(screen.queryByTestId('authowl-error')).toBeNull();
  });

  it('reports whether a session was created, not merely that sign-up worked', async () => {
    // Verification-required projects return no session; the caller has to show
    // "check your email" rather than navigating into the app.
    signUpEmail.mockResolvedValue({ data: { sessionCreated: false }, error: null });
    const onSignedUp = vi.fn();
    render(<SignUp onSignedUp={onSignedUp} />);
    type('authowl-signup-name', 'Mona');
    type('authowl-signup-email', 'mona@example.test');
    type('authowl-signup-password', 'correct horse');
    fireEvent.click(button('authowl-signup-submit'));

    await waitFor(() => expect(onSignedUp).toHaveBeenCalledWith({ sessionCreated: false }));
  });

  it('collects and sends the project legal-consent version', async () => {
    publicConfig.value = {
      ...publicConfig.value,
      legal: {
        required: true,
        version: 7,
        termsUrl: 'https://example.test/terms',
        privacyUrl: 'https://example.test/privacy',
      },
    };
    signUpEmail.mockResolvedValue({ data: { sessionCreated: true }, error: null });
    render(<SignUp />);
    type('authowl-signup-name', 'Mona');
    type('authowl-signup-email', 'mona@example.test');
    type('authowl-signup-password', 'correct horse');

    expect(button('authowl-signup-submit').disabled).toBe(true);
    expect(byId('authowl-signup-consent-box')).toBeTruthy();
    expect(byId('authowl-signup-terms')).toBeTruthy();
    expect(byId('authowl-signup-privacy')).toBeTruthy();
    fireEvent.click(byId('authowl-signup-consent'));
    expect(button('authowl-signup-submit').disabled).toBe(false);
    fireEvent.click(button('authowl-signup-submit'));

    await waitFor(() => expect(signUpEmail).toHaveBeenCalledWith(expect.objectContaining({
      consentVersion: 7,
    })));
  });

  it('renders exact privacy notices and sends explicit optional choices', async () => {
    publicConfig.value = {
      ...publicConfig.value,
      privacy: {
        notices: [{
          noticeId: '11111111-1111-4111-8111-111111111111',
          noticeVersionId: '22222222-2222-4222-8222-222222222222',
          code: 'signup_notice',
          version: 1,
          title: { en: 'Privacy at sign-up', ar: 'الخصوصية عند التسجيل' },
          body: { en: 'How this app uses your data.', ar: 'كيفية استخدام التطبيق لبياناتك.' },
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
          title: { en: 'Optional research', ar: 'أبحاث اختيارية' },
          description: { en: 'Help improve the app.', ar: 'المساعدة في تحسين التطبيق.' },
          digest: { en: 'c'.repeat(64), ar: 'd'.repeat(64) },
          activityCodes: ['research'],
          dataCategories: ['usage'],
        }],
      },
    };
    signUpEmail.mockResolvedValue({ data: { sessionCreated: true }, error: null });
    render(<SignUp />);
    expect(screen.getByText('How this app uses your data.')).toBeTruthy();
    fireEvent.click(byId('authowl-signup-purpose-research'));
    type('authowl-signup-name', 'Mona');
    type('authowl-signup-email', 'mona@example.test');
    type('authowl-signup-password', 'correct horse');
    fireEvent.click(button('authowl-signup-submit'));

    await waitFor(() => expect(signUpEmail).toHaveBeenCalledWith(expect.objectContaining({
      privacyEvidence: {
        locale: 'en',
        correlationId: expect.any(String),
        noticeVersionIds: ['22222222-2222-4222-8222-222222222222'],
        consentDecisions: [expect.objectContaining({
          purposeCode: 'research',
          decision: 'granted',
        })],
      },
    })));
  });

  it('uses AuthOwl gold in both default themes', () => {
    for (const theme of [defaultTheme, darkTheme]) {
      const styles = createStyles(theme);
      expect(theme.accent).toBe('#F5B84C');
      expect(theme.accentText).toBe('#241703');
      expect(styles.consentBoxChecked.backgroundColor).toBe('#F5B84C');
      expect(styles.button.backgroundColor).toBe('#F5B84C');
    }
  });

  it('surfaces a failure without calling back', async () => {
    signUpEmail.mockResolvedValue({ data: null, error: { code: 'USER_ALREADY_EXISTS' } });
    const onSignedUp = vi.fn();
    render(<SignUp onSignedUp={onSignedUp} />);
    type('authowl-signup-name', 'Mona');
    type('authowl-signup-email', 'mona@example.test');
    type('authowl-signup-password', 'correct horse');
    fireEvent.click(button('authowl-signup-submit'));

    await waitFor(() => expect(screen.getByTestId('authowl-error')).toBeTruthy());
    expect(onSignedUp).not.toHaveBeenCalled();
  });
});

describe('<EmailOtpForm />', () => {
  beforeEach(() => {
    sendOtp.mockReset();
    signInEmailOtp.mockReset();
    checkSignIn.mockReset();
  });

  async function verifyUnanswered() {
    sendOtp.mockResolvedValue({ data: { success: true }, error: null });
    signInEmailOtp.mockResolvedValue({
      data: null,
      error: { status: 0, code: 'REQUEST_TIMEOUT', message: 'The request timed out.' },
    });
    const onSignedIn = vi.fn();
    render(<EmailOtpForm onSignedIn={onSignedIn} />);
    type('authowl-emailotp-email', 'mona@example.test');
    fireEvent.click(button('authowl-emailotp-request'));
    await waitFor(() => expect(screen.getByTestId('authowl-emailotp-code')).toBeTruthy());
    type('authowl-emailotp-code', '123456');
    fireEvent.click(button('authowl-emailotp-verify'));
    return onSignedIn;
  }

  it('signs in when a verify that went unanswered did sign the user in (AO-316)', async () => {
    checkSignIn.mockResolvedValue('signed-in');
    const onSignedIn = await verifyUnanswered();

    await waitFor(() => expect(onSignedIn).toHaveBeenCalledTimes(1));
    expect(checkSignIn).toHaveBeenCalledWith({ email: 'mona@example.test' });
    expect(screen.queryByTestId('authowl-error')).toBeNull();
  });

  it('never calls an unanswered verify an invalid code, and names the control that gets a new one (AO-316)', async () => {
    checkSignIn.mockResolvedValue('signed-out');
    const onSignedIn = await verifyUnanswered();

    await waitFor(() => expect(screen.getByTestId('authowl-error').textContent).toBe(
      'We could not confirm the result, and you are not signed in. Try again, or choose “Use a different email” to get a new code.',
    ));
    expect(screen.queryByText('That code is invalid or expired.')).toBeNull();
    expect(screen.queryByText('Request a new code')).toBeNull();
    expect(onSignedIn).not.toHaveBeenCalled();
    fireEvent.click(byId('authowl-emailotp-change'));
    await waitFor(() => expect(input('authowl-emailotp-email').value).toBe('mona@example.test'));
  });

  // AO-432: the form called the code wrong for every refusal.
  const CODE_WAS_WRONG = 'That code is invalid or expired.';
  const NOT_THE_CODE =
    'We could not complete this request. Try again, or choose “Use a different email” to get a new code.';
  const NOT_THE_CODE_AR =
    'تعذر إكمال الطلب. حاول مرة أخرى، أو اختر «استخدام بريد إلكتروني آخر» للحصول على رمز جديد.';
  const DEAD = 'This code no longer works. Choose “Use a different email” to get a new one.';
  const DEAD_AR = 'لم يعد هذا الرمز صالحًا. اختر «استخدام بريد إلكتروني آخر» للحصول على رمز جديد.';
  it.each([
    ['a wrong code', 'en', { status: 400, code: 'INVALID_OTP', message: 'Invalid OTP' }, CODE_WAS_WRONG],
    ['an expired code', 'en', { status: 400, code: 'OTP_EXPIRED', message: 'OTP expired' }, DEAD],
    ['an expired code', 'ar', { status: 400, code: 'OTP_EXPIRED', message: 'OTP expired' }, DEAD_AR],
    ['a refused session', 'en', { status: 401, code: 'UNAUTHORIZED', message: 'Unauthorized' }, NOT_THE_CODE],
    ['a refusal with a sentence of its own', 'ar', { status: 401, message: 'invalid publishable key' }, NOT_THE_CODE_AR],
    ['a refusal with no body', 'en', { status: 403 }, NOT_THE_CODE],
    ['closed sign-ups', 'en', { status: 403, code: 'SIGNUP_NOT_ALLOWED', message: 'This application is not accepting new sign-ups.' }, 'This app is not accepting new sign-ups.'],
    ['closed sign-ups', 'ar', { status: 403, code: 'SIGNUP_NOT_ALLOWED', message: 'This application is not accepting new sign-ups.' }, 'لا يقبل هذا التطبيق تسجيلات جديدة.'],
    ['a code out of guesses', 'en', { status: 403, code: 'TOO_MANY_ATTEMPTS', message: 'Too many attempts' }, DEAD],
    ['a code out of guesses', 'ar', { status: 403, code: 'TOO_MANY_ATTEMPTS', message: 'Too many attempts' }, DEAD_AR],
    ['a rate limit', 'en', { status: 429, code: 'TOO_MANY_ATTEMPTS' }, 'Too many attempts. Try again shortly.'],
  ])('says what is true after %s, in %s (AO-432)', async (_name, shownIn, error, shown) => {
    locale.value = shownIn;
    sendOtp.mockResolvedValue({ data: { success: true }, error: null });
    signInEmailOtp.mockResolvedValue({ data: null, error });
    render(<EmailOtpForm />);
    type('authowl-emailotp-email', 'mona@example.test');
    fireEvent.click(button('authowl-emailotp-request'));
    await waitFor(() => expect(screen.getByTestId('authowl-emailotp-code')).toBeTruthy());
    type('authowl-emailotp-code', '123456');
    fireEvent.click(button('authowl-emailotp-verify'));

    await waitFor(() => expect(screen.getByTestId('authowl-error').textContent).toBe(shown));
  });

  it('advances to the code stage only after the code is sent', async () => {
    sendOtp.mockResolvedValue({ data: { success: true }, error: null });
    render(<EmailOtpForm />);
    type('authowl-emailotp-email', 'mona@example.test');
    fireEvent.click(button('authowl-emailotp-request'));

    await waitFor(() => expect(screen.getByTestId('authowl-emailotp-code')).toBeTruthy());
    expect(sendOtp).toHaveBeenCalledWith({ email: 'mona@example.test', type: 'sign-in' });
  });

  it('stays on the email stage when sending fails', async () => {
    sendOtp.mockResolvedValue({ data: null, error: { code: 'RATE_LIMITED' } });
    render(<EmailOtpForm />);
    type('authowl-emailotp-email', 'mona@example.test');
    fireEvent.click(button('authowl-emailotp-request'));

    await waitFor(() => expect(screen.getByTestId('authowl-error')).toBeTruthy());
    expect(screen.queryByTestId('authowl-emailotp-code')).toBeNull();
  });

  it('verifies the code against the address it was sent to', async () => {
    sendOtp.mockResolvedValue({ data: { success: true }, error: null });
    signInEmailOtp.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
    const onSignedIn = vi.fn();
    render(<EmailOtpForm onSignedIn={onSignedIn} />);
    type('authowl-emailotp-email', 'mona@example.test');
    fireEvent.click(button('authowl-emailotp-request'));

    await waitFor(() => expect(screen.getByTestId('authowl-emailotp-code')).toBeTruthy());
    type('authowl-emailotp-code', '123456');
    fireEvent.click(button('authowl-emailotp-verify'));

    await waitFor(() => expect(signInEmailOtp).toHaveBeenCalledWith({
      email: 'mona@example.test',
      otp: '123456',
    }));
    expect(onSignedIn).toHaveBeenCalledTimes(1);
  });

  it('discards a code minted for the previous address', async () => {
    sendOtp.mockResolvedValue({ data: { success: true }, error: null });
    render(<EmailOtpForm />);
    type('authowl-emailotp-email', 'mona@example.test');
    fireEvent.click(button('authowl-emailotp-request'));

    await waitFor(() => expect(screen.getByTestId('authowl-emailotp-code')).toBeTruthy());
    type('authowl-emailotp-code', '123456');
    fireEvent.click(byId('authowl-emailotp-change'));

    await waitFor(() => expect(screen.getByTestId('authowl-emailotp-email')).toBeTruthy());
    fireEvent.click(button('authowl-emailotp-request'));
    await waitFor(() => expect(screen.getByTestId('authowl-emailotp-code')).toBeTruthy());
    // Carrying the old code forward could only ever fail against a new address.
    expect(input('authowl-emailotp-code').value).toBe('');
  });
});

describe('<SocialButtons />', () => {
  beforeEach(() => {
    signInSocial.mockReset();
    checkSignIn.mockReset();
  });

  function provider(id: string, token: ProviderToken = { token: 'id-token' }): SocialProvider {
    return { id, label: id, getIdToken: vi.fn().mockResolvedValue(token) };
  }
  type ProviderToken = { token: string } | null;

  it('renders nothing when the app configured no providers', () => {
    render(<SocialButtons providers={[]} />);
    expect(screen.queryByTestId('authowl-social')).toBeNull();
  });

  it('exchanges the provider ID token for a session', async () => {
    signInSocial.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
    const onSignedIn = vi.fn();
    render(<SocialButtons providers={[provider('google')]} onSignedIn={onSignedIn} />);
    fireEvent.click(button('authowl-social-google'));

    await waitFor(() => expect(signInSocial).toHaveBeenCalledWith({
      provider: 'google',
      idToken: { token: 'id-token' },
    }));
    expect(onSignedIn).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['signed-in', 1, null],
    ['signed-out', 0, 'We could not confirm the result, and you are not signed in. Try again.'],
  ] as const)('settles an unanswered ID-token exchange by asking the server: %s (AO-316)', async (outcome, signedIn, message) => {
    signInSocial.mockResolvedValue({
      data: null,
      error: { status: 0, code: 'REQUEST_TIMEOUT', message: 'The request timed out.' },
    });
    checkSignIn.mockResolvedValue(outcome);
    const onSignedIn = vi.fn();
    render(<SocialButtons providers={[provider('google')]} onSignedIn={onSignedIn} />);
    fireEvent.click(button('authowl-social-google'));

    if (signedIn) await waitFor(() => expect(onSignedIn).toHaveBeenCalledTimes(1));
    else await waitFor(() => expect(screen.getByTestId('authowl-social-error').textContent).toBe(message));
    // An ID token names no account the screen can compare.
    expect(checkSignIn).toHaveBeenCalledWith(undefined);
    expect(onSignedIn).toHaveBeenCalledTimes(signedIn);
    expect(screen.queryByTestId('authowl-social-error')?.textContent ?? null).toBe(message);
  });

  it('treats a cancelled provider sheet as neither success nor failure', async () => {
    const onSignedIn = vi.fn();
    render(<SocialButtons providers={[provider('apple', null)]} onSignedIn={onSignedIn} />);
    fireEvent.click(button('authowl-social-apple'));

    await waitFor(() => expect(button('authowl-social-apple').disabled).toBe(false));
    expect(signInSocial).not.toHaveBeenCalled();
    expect(onSignedIn).not.toHaveBeenCalled();
    expect(screen.queryByTestId('authowl-social-error')).toBeNull();
  });

  it('locks the other providers while one flow is in progress', async () => {
    let release: (value: { token: string }) => void = () => {};
    const slow: SocialProvider = {
      id: 'google',
      label: 'Google',
      getIdToken: () => new Promise((resolve) => { release = resolve; }),
    };
    render(<SocialButtons providers={[slow, provider('apple')]} />);
    fireEvent.click(button('authowl-social-google'));

    // Two provider sheets at once would race to establish a session.
    await waitFor(() => expect(button('authowl-social-apple').disabled).toBe(true));
    release({ token: 'id-token' });
  });

  it('reports a rejected provider SDK without stranding the buttons', async () => {
    const failing: SocialProvider = {
      id: 'google',
      label: 'Google',
      getIdToken: () => Promise.reject(new Error('sdk unavailable')),
    };
    render(<SocialButtons providers={[failing]} />);
    fireEvent.click(button('authowl-social-google'));

    await waitFor(() => expect(screen.getByTestId('authowl-social-error')).toBeTruthy());
    expect(button('authowl-social-google').disabled).toBe(false);
  });
});
