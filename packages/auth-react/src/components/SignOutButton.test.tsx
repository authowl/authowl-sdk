// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { catalogs } from '@authowl/core/i18n';

const mocks = vi.hoisted(() => ({ signOut: vi.fn(), redirect: vi.fn(), locale: 'en' as 'en' | 'ar' }));
vi.mock('../hooks', () => ({
  useSignOut: () => ({ signOut: mocks.signOut }),
  useUser: () => ({ isLoaded: true, user: { id: 'u', name: 'Ada', email: 'ada@example.com', phoneNumber: null, image: null } }),
}));
vi.mock('../provider', () => ({ useAuthOwlContext: () => ({ locale: mocks.locale }) }));
vi.mock('./redirect', () => ({ safeRedirect: mocks.redirect }));
vi.mock('./AuthOwlBadge', () => ({ AuthOwlBadge: () => null }));
vi.mock('./UserProfile', () => ({ UserProfile: () => null }));

import { SignOutButton } from './SignOutButton';
import { UserButton } from './UserButton';

const FAILED = { data: null, error: { status: 500, message: 'internal error' } };
const DONE = { data: { success: true }, error: null };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.locale = 'en';
});
afterEach(cleanup);

const press = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });

describe.each([['en', catalogs.en], ['ar', catalogs.ar]] as const)('a sign-out that failed (%s)', (locale, catalog) => {
  beforeEach(() => { mocks.locale = locale; });

  it('keeps the user on the page, says so, and can be tried again', async () => {
    const onSignedOut = vi.fn();
    mocks.signOut.mockResolvedValueOnce(FAILED).mockResolvedValueOnce(DONE);
    render(<SignOutButton redirectTo="/bye" onSignedOut={onSignedOut} />);

    await press(catalog['signOut.button']);
    expect(screen.getByRole('alert').textContent).toBe(catalog['signOut.error']);
    expect(onSignedOut).not.toHaveBeenCalled();
    expect(mocks.redirect).not.toHaveBeenCalled();

    await press(catalog['signOut.button']);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(onSignedOut).toHaveBeenCalledOnce();
    expect(mocks.redirect).toHaveBeenCalledExactlyOnceWith('/bye');
  });

  it('is given to a host that shows it itself', async () => {
    const cleanUp = vi.fn();
    const shown = vi.fn(() => cleanUp);
    mocks.signOut.mockResolvedValueOnce(FAILED).mockResolvedValueOnce(DONE);
    render(<SignOutButton onErrorChange={shown} />);

    await press(catalog['signOut.button']);
    expect(shown).toHaveBeenLastCalledWith(catalog['signOut.error']);
    expect(screen.queryByRole('alert')).toBeNull();

    await press(catalog['signOut.button']);
    expect(shown).toHaveBeenLastCalledWith(null);
    expect(cleanUp).not.toHaveBeenCalled();
  });

  it('is gone when the user menu was closed and opened again', async () => {
    mocks.signOut.mockResolvedValue(FAILED);
    render(<UserButton />);
    await press(catalog['userButton.openMenuAria']);
    await press(catalog['userButton.signOut']);
    await press(catalog['userButton.openMenuAria']);
    await press(catalog['userButton.openMenuAria']);
    expect(screen.getByRole('button', { name: catalog['userButton.signOut'] })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('is shown in the user menu, which stays open', async () => {
    mocks.signOut.mockResolvedValue(FAILED);
    render(<UserButton />);
    await press(catalog['userButton.openMenuAria']);
    await press(catalog['userButton.signOut']);
    expect(screen.getByRole('alert').textContent).toBe(catalog['signOut.error']);
    expect(screen.getByRole('button', { name: catalog['userButton.signOut'] })).toHaveProperty('disabled', false);
  });
});
