// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { signInEmail, checkSignIn, snapshot } = vi.hoisted(() => ({
  signInEmail: vi.fn(),
  checkSignIn: vi.fn(),
  snapshot: { data: null as unknown, error: null as unknown, isPending: false },
}));

vi.mock('../provider', () => ({
  useAuthOwlClient: () => ({
    signIn: { email: signInEmail },
    sessionStore: { getSnapshot: () => snapshot },
    checkSignIn,
  }),
  usePublicConfig: () => ({ data: null, isLoading: false, state: 'error' }),
  useAuthOwlLocale: () => 'en',
}));

import { SignIn } from './SignIn';

const email = () => screen.getByTestId('authowl-signin-email') as HTMLInputElement;
const password = () => screen.getByTestId('authowl-signin-password') as HTMLInputElement;
const submit = () => screen.getByTestId('authowl-signin-submit') as HTMLButtonElement;

function fill(emailValue = 'mona@example.test', passwordValue = 'correct horse') {
  fireEvent.change(email(), { target: { value: emailValue } });
  fireEvent.change(password(), { target: { value: passwordValue } });
}

describe('<SignIn />', () => {
  beforeEach(() => {
    signInEmail.mockReset();
    checkSignIn.mockReset();
    Object.assign(snapshot, { data: null, error: null, isPending: false });
  });
  afterEach(cleanup);

  it('renders localized labels from the shared catalog', () => {
    render(<SignIn />);
    // Proves the RN components read @authowl/core/i18n rather than carrying
    // their own strings, which would drift from the web wording. 'Sign in' is
    // the value of both signIn.title and signIn.submit, so match on the field
    // labels and the button rather than a bare text lookup.
    expect(email().getAttribute('aria-label')).toBe('Email');
    expect(password().getAttribute('aria-label')).toBe('Password');
    expect(submit().textContent).toContain('Sign in');
  });

  it('keeps submit disabled until both credentials are present', () => {
    render(<SignIn />);
    expect(submit().disabled).toBe(true);

    fireEvent.change(email(), { target: { value: 'mona@example.test' } });
    expect(submit().disabled).toBe(true);

    fireEvent.change(password(), { target: { value: 'correct horse' } });
    expect(submit().disabled).toBe(false);
  });

  it('trims the email but never the password', async () => {
    signInEmail.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
    render(<SignIn />);
    fill('  mona@example.test  ', ' spaces matter ');
    fireEvent.click(submit());

    await waitFor(() => expect(signInEmail).toHaveBeenCalledWith({
      email: 'mona@example.test',
      password: ' spaces matter ',
    }));
  });

  it('signals success only after a session is established', async () => {
    signInEmail.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
    const onSignedIn = vi.fn();
    render(<SignIn onSignedIn={onSignedIn} />);
    fill();
    fireEvent.click(submit());

    await waitFor(() => expect(onSignedIn).toHaveBeenCalledTimes(1));
  });

  it('hands a second-factor challenge back to the host app', async () => {
    signInEmail.mockResolvedValue({ data: { twoFactorRedirect: true }, error: null });
    const onSignedIn = vi.fn();
    const onSecondFactorRequired = vi.fn();
    render(
      <SignIn
        onSignedIn={onSignedIn}
        onSecondFactorRequired={onSecondFactorRequired}
      />,
    );
    fill();
    fireEvent.click(submit());

    await waitFor(() => expect(submit().disabled).toBe(false));
    // A 2FA challenge is not a session. Reporting success here would let an app
    // navigate past the second factor entirely.
    expect(onSignedIn).not.toHaveBeenCalled();
    expect(onSecondFactorRequired).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('authowl-error')).toBeNull();
  });

  it.each([
    ['signed-in', true, null],
    ['signed-out', false, 'We could not confirm the result, and you are not signed in. Try again.'],
    ['unknown', false, 'We could not confirm the result. Try again.'],
  ] as const)('settles an unanswered sign-in by asking the server: %s (AO-316)', async (outcome, signedIn, message) => {
    signInEmail.mockResolvedValue({
      data: null,
      error: { status: 0, code: 'REQUEST_TIMEOUT', message: 'The request timed out.' },
    });
    checkSignIn.mockResolvedValue(outcome);
    const onSignedIn = vi.fn();
    render(<SignIn onSignedIn={onSignedIn} />);
    fill();
    fireEvent.click(submit());

    if (signedIn) await waitFor(() => expect(onSignedIn).toHaveBeenCalledTimes(1));
    else await waitFor(() => expect(screen.getByTestId('authowl-error').textContent).toBe(message));
    expect(checkSignIn).toHaveBeenCalledWith({ email: 'mona@example.test' });
    expect(onSignedIn).toHaveBeenCalledTimes(signedIn ? 1 : 0);
    expect(screen.queryByTestId('authowl-error')?.textContent ?? null).toBe(message);
    expect(screen.queryByText('Sign in failed')).toBeNull();
  });

  it.each([
    // An app that never subscribes to the store (no useSession or useAuth)
    // leaves it pending forever, so its forms never re-check.
    ['never settled', { data: null, error: null, isPending: true }],
    ['after a failed read', { data: null, error: { status: 0, code: 'FETCH_ERROR' }, isPending: false }],
  ] as const)('keeps the transport copy, and never re-checks, when the store at submit is %s (AO-316)', async (_state, state) => {
    Object.assign(snapshot, state);
    signInEmail.mockResolvedValue({
      data: null,
      error: { status: 0, code: 'REQUEST_TIMEOUT', message: 'The request timed out.' },
    });
    checkSignIn.mockResolvedValue('signed-in');
    const onSignedIn = vi.fn();
    render(<SignIn onSignedIn={onSignedIn} />);
    fill();
    fireEvent.click(submit());

    await waitFor(() => expect(screen.getByTestId('authowl-error').textContent).toBe(
      'The request timed out before we got an answer. Check your connection and try again.',
    ));
    expect(checkSignIn).not.toHaveBeenCalled();
    expect(onSignedIn).not.toHaveBeenCalled();
  });

  it('shows a localized failure and stays on the form', async () => {
    signInEmail.mockResolvedValue({ data: null, error: { code: 'INVALID_CREDENTIALS' } });
    const onSignedIn = vi.fn();
    render(<SignIn onSignedIn={onSignedIn} />);
    fill();
    fireEvent.click(submit());

    await waitFor(() => expect(screen.getByTestId('authowl-error')).toBeTruthy());
    expect(onSignedIn).not.toHaveBeenCalled();
  });

  // NOT covered here: a client that throws instead of resolving. The component
  // handles it (the catch sets a localized error and the finally clears busy,
  // verified by instrumenting the branch), but vitest reports the mock's
  // recorded error as an unhandled failure regardless of the component
  // catching it, so the assertion would test the harness rather than the code.
  it('only renders the forgot-password link when a handler is given', () => {
    const { rerender } = render(<SignIn />);
    expect(screen.queryByTestId('authowl-signin-forgot')).toBeNull();

    rerender(<SignIn onForgotPassword={() => {}} />);
    expect(screen.getByTestId('authowl-signin-forgot')).toBeTruthy();
  });
});
