// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  signInSocial: vi.fn(
    async (): Promise<{
      data: { redirect: boolean; url: string } | null;
      error: { code: string } | null;
    }> => ({
      data: { redirect: true, url: 'https://accounts.example.test/oauth' },
      error: null,
    }),
  ),
}));

const project = vi.hoisted(() => ({ config: { environmentId: '2f1c9a84-6b3d-4e57-9a10-5c8d7e2b4f60' } as Record<string, unknown> }));

vi.mock('../hooks', () => ({
  useSignIn: () => ({ signInSocial: mocks.signInSocial }),
  // The buttons park which provider is being tried before navigating away, and
  // that is scoped per project, so the recorder needs the resolved config.
  usePublicConfig: () => ({
    config: project.config,
    isLoading: false,
    isError: false,
  }),
}));

vi.mock('../i18n', () => ({
  useLocale: () => 'ar',
  useServerError: () => (error: { code?: string } | null, fallback: string) =>
    ({ CONSENT_REQUIRED: 'our text for the code', RATE_LIMITED: 'our text for the limit', 'RATE_LIMITED.retryIn': 'try in {duration}', INVALID_CODE: 'our text for a typed code' })[error?.code ?? ''] ?? fallback,
  useT: () => (key: string, values?: { provider?: string }) =>
    key === 'social.continueWith' ? `Continue with ${values?.provider}`
      : key === 'social.signUpWith' ? `Sign up with ${values?.provider}` : key,
}));

import { SocialButtons } from './SocialButtons';

describe('SocialButtons OAuth return destination', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(cleanup);

  it.each([null, 'social:google'] as const)('reuses an explicit %s hint without reading storage', (lastUsed) => {
    const read = vi.spyOn(Storage.prototype, 'getItem');
    try {
      render(<SocialButtons providers={['google']} lastUsed={lastUsed} />);
      expect(read).not.toHaveBeenCalled();
      expect(Boolean(screen.queryByText('signIn.lastUsed'))).toBe(lastUsed !== null);
    } finally {
      read.mockRestore();
    }
  });

  it('returns to the current page when no callback is configured', async () => {
    render(<SocialButtons providers={['google']} />);

    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));

    await waitFor(() =>
      expect(mocks.signInSocial).toHaveBeenCalledWith({
        provider: 'google',
        callbackURL: window.location.href,
        // Named so a start failure comes back HERE. Without it the first-party
        // transport strands the user on raw JSON at the auth host.
        errorCallbackURL: window.location.href,
      }),
    );
  });

  it('preserves an explicit callback destination', async () => {
    render(
      <SocialButtons
        providers={['google']}
        callbackURL="https://app.example.test/auth/complete"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));

    await waitFor(() =>
      expect(mocks.signInSocial).toHaveBeenCalledWith({
        provider: 'google',
        callbackURL: 'https://app.example.test/auth/complete',
        errorCallbackURL: window.location.href,
      }),
    );
  });

  it('shows a spinner and keeps it after a successful start (redirect persists)', async () => {
    const { container } = render(<SocialButtons providers={['google']} />);

    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));

    await waitFor(() => expect(mocks.signInSocial).toHaveBeenCalled());
    // Browser redirects away on success: spinner + aria-busy persist (not reset).
    await waitFor(() => expect(container.querySelector('.ba-spinner')).not.toBeNull());
    expect(screen.getByRole('button', { name: 'social.redirecting' }).getAttribute('aria-busy')).toBe(
      'true',
    );
  });

  it('clears its redirect state on persisted pageshow and can start another provider', async () => {
    const { container } = render(<SocialButtons providers={['google', 'github']} />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(mocks.signInSocial).toHaveResolved());
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Continue with GitHub' }).disabled).toBe(true);
    fireEvent(window, new PageTransitionEvent('pageshow', { persisted: false }));
    expect(screen.getByRole('button', { name: 'social.redirecting' })).toBeTruthy();
    fireEvent(window, new PageTransitionEvent('pageshow', { persisted: true }));
    expect(container.querySelector('.ba-spinner')).toBeNull();
    for (const button of screen.getAllByRole<HTMLButtonElement>('button')) expect(button.disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Continue with GitHub' }));
    await waitFor(() => expect(mocks.signInSocial).toHaveBeenLastCalledWith(expect.objectContaining({ provider: 'github' })));
  });

  it('announces the visible Last used chip as a description', () => {
    render(<SocialButtons providers={['google', 'github']} lastUsed="social:google" />);
    const google = screen.getByRole('button', { name: 'Continue with Google', description: 'signIn.lastUsed' });
    expect(document.getElementById(google.getAttribute('aria-describedby')!)).toBe(screen.getByText('signIn.lastUsed'));
    expect(screen.getByRole('button', { name: 'Continue with GitHub' }).getAttribute('aria-describedby')).toBeNull();
  });

  it('uses sign-up names without a Last used chip', () => {
    render(<SocialButtons providers={['google', 'github']} lastUsed="social:google" signUp />);
    expect(screen.getByRole('button', { name: 'Sign up with Google' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign up with GitHub' })).toBeTruthy();
    expect(screen.queryByText('signIn.lastUsed')).toBeNull();
  });

  it('clears the spinner and re-enables when the start fails', async () => {
    mocks.signInSocial.mockResolvedValueOnce({ data: null, error: { code: 'X' } });
    const { container } = render(<SocialButtons providers={['google']} />);

    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));

    await waitFor(() => expect(mocks.signInSocial).toHaveBeenCalled());
    // No redirect happened: back to idle - spinner gone, aria-busy cleared, re-enabled.
    await waitFor(() => expect(container.querySelector('.ba-spinner')).toBeNull());
    const button = screen.getByRole('button', { name: 'Continue with Google' });
    expect(button.getAttribute('aria-busy')).toBeNull();
    expect(button.hasAttribute('disabled')).toBe(false);
  });
});

describe('a sign-in that came back refused', () => {
  afterEach(() => {
    cleanup();
    window.history.replaceState(null, '', '/');
  });

  it.each([
    ['a code we know', 'CONSENT_REQUIRED', 'our text for the code'],
    ['any other value, which is never shown itself', 'call-0900-now', 'signIn.error.failed'],
    ["our server's one lower-case code", 'rate_limited', 'our text for the limit'],
    ['a text that needs a value', 'RATE_LIMITED.retryIn', 'signIn.error.failed'],
    ["a provider's reason, never read as a typed code", 'invalid_code', 'signIn.error.failed'],
  ])('is explained once, also with no social provider: %s', async (_name, code, text) => {
    window.history.replaceState(null, '', `/sign-in?next=%2Fhome&authowl_error=${code}`);
    render(<SocialButtons providers={[]} />);
    expect((await screen.findByRole('alert')).textContent).toBe(text);
    expect(window.location.search).toBe('?next=%2Fhome');
  });

  it('draws nothing when nothing failed and no provider is on', () => {
    const { container } = render(<SocialButtons providers={[]} />);
    expect(container.innerHTML).toBe('');
  });
});

describe('the privacy notices beside the buttons', () => {
  const notices = ['one', 'two'].map((id) => ({
    noticeVersionId: id, title: { en: id, ar: `عنوان ${id}` }, body: { en: id, ar: `نص ${id}` }, purposeCodes: [],
  }));
  beforeEach(() => {
    vi.clearAllMocks();
    project.config.privacy = { notices, consentPurposes: [] };
  });
  afterEach(() => {
    cleanup();
    delete project.config.privacy;
  });
  const google = () => fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
  const sent = () => (mocks.signInSocial.mock.calls as unknown[][])[0]![0];

  it('are shown in the language of the page, and the sign-in says so', async () => {
    render(<SocialButtons providers={['google']} />);
    await screen.findByText('privacy.signup.description');
    for (const notice of notices) expect(screen.getByText(notice.body.ar)).toBeDefined();
    google();
    expect(sent()).toMatchObject({ privacyEvidence: { locale: 'ar', noticeVersionIds: ['one', 'two'] } });
    await waitFor(() => expect(mocks.signInSocial).toHaveBeenCalledTimes(1));
  });

  it('are shown for a company sign-in too, where no provider is on', async () => {
    const shown: React.RefObject<unknown> = { current: undefined };
    const view = render(<SocialButtons providers={[]} shownForCompany={shown as never} />);
    await screen.findByText('privacy.signup.description');
    expect(shown.current).toEqual({ locale: 'ar', noticeVersionIds: ['one', 'two'] });
    view.unmount();
    expect(shown.current).toBeUndefined();
  });

  it('are left out where they are not needed', async () => {
    render(<SocialButtons providers={[]} />);
    render(<SocialButtons providers={['google']} signUp />);
    project.config.privacy = { notices: [], consentPurposes: [] };
    render(<SocialButtons providers={['github']} />);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText('privacy.signup.description')).toBeNull();
  });
});
