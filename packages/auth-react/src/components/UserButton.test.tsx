// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { user } = vi.hoisted(() => ({ user: {
  id: 'user-1',
  name: 'Ada Lovelace' as string | null,
  email: 'ada@example.com',
  phoneNumber: null,
  image: 'https://lh3.googleusercontent.com/avatar.jpg' as string | null,
} }));

vi.mock('../hooks', () => ({
  useUser: () => ({
    user,
    isLoaded: true,
  }),
  useSignOut: () => ({ signOut: vi.fn() }),
}));

vi.mock('../i18n', () => ({
  useT: () => (key: string) => key,
  useServerError: () => () => '',
}));

vi.mock('./AuthOwlBadge', () => ({ AuthOwlBadge: () => null }));
vi.mock('./UserProfile', () => ({ UserProfile: () => null }));

import { UserButton } from './UserButton';

afterEach(cleanup);

describe('UserButton avatar', () => {
  beforeEach(() => {
    user.name = 'Ada Lovelace';
    user.image = 'https://lh3.googleusercontent.com/avatar.jpg';
  });

  it('shows an uppercase initial for an email-only user', () => {
    user.name = null;
    user.image = null;
    const { container } = render(<UserButton />);
    expect(container.querySelector('.ba-avatar-fallback')?.textContent).toBe('A');
  });

  it('loads provider images without a cross-site referrer and falls back after an error', () => {
    const { container } = render(<UserButton />);
    const image = container.querySelector('img.ba-avatar') as HTMLImageElement;

    expect(image.getAttribute('referrerpolicy')).toBe('no-referrer');
    fireEvent.error(image);

    expect(container.querySelector('img.ba-avatar')).toBeNull();
    expect(container.querySelector('.ba-avatar-fallback')?.textContent).toBe('A');
  });
});

describe('UserButton menu', () => {
  beforeEach(() => {
    user.name = 'Ada Lovelace';
    user.email = 'ada@example.com';
  });
  const show = () => {
    const view = render(<><UserButton /><button>outside</button></>);
    const trigger = view.getByRole('button', { name: 'userButton.openMenuAria' });
    fireEvent.click(trigger);
    const menu = () => view.container.querySelector('.ba-user-menu');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.getAttribute('aria-controls')).toBe(menu()!.id);
    return { ...view, trigger, menu };
  };

  it('says who is signed in, and says a contact once when there is no name', () => {
    const { menu } = show();
    expect(menu()!.querySelector('strong')!.textContent).toBe('Ada Lovelace');
    expect(menu()!.querySelector('small')!.textContent).toBe('ada@example.com');
    cleanup();
    user.name = ' ';
    const nameless = show();
    expect(nameless.menu()!.querySelector('strong')!.textContent).toBe('ada@example.com');
    expect(nameless.menu()!.querySelector('small')).toBeNull();
  });

  it('closes on Escape and gives the focus back', () => {
    const { menu, trigger } = show();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('keeps Escape to itself inside a dialog of the host', () => {
    const hostClose = vi.fn();
    const view = render(<div onKeyDown={(event) => { if (event.key === 'Escape') hostClose(); }}><UserButton /></div>);
    const trigger = view.getByRole('button', { name: 'userButton.openMenuAria' });
    fireEvent.click(trigger);
    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(view.container.querySelector('.ba-user-menu')).toBeNull();
    expect(hostClose).not.toHaveBeenCalled();
    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(hostClose).toHaveBeenCalledOnce();
  });

  it('uses up an Escape pressed on the page, and closes for a part of the page that stops its events', () => {
    const { menu, trigger, getByText } = show();
    expect(fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(false);
    expect(menu()).toBeNull();
    expect(fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(true);
    fireEvent.click(trigger);
    getByText('outside').addEventListener('pointerdown', (event) => event.stopPropagation());
    fireEvent.pointerDown(getByText('outside'));
    expect(menu()).toBeNull();
  });

  it.each(['open', 'closed'] as const)('knows a press inside from one outside when the host draws it in a shadow root (%s)', (mode) => {
    const host = document.body.appendChild(document.createElement('div'));
    const inside = host.attachShadow({ mode }).appendChild(document.createElement('div'));
    const view = render(<UserButton />, { container: inside });
    fireEvent.click(inside.querySelector('button')!);
    fireEvent(inside.querySelector('.ba-user-menu-item')!, new Event('pointerdown', { bubbles: true, composed: true }));
    expect(inside.querySelector('.ba-user-menu')).not.toBeNull();
    fireEvent(document.body, new Event('pointerdown', { bubbles: true, composed: true }));
    expect(inside.querySelector('.ba-user-menu')).toBeNull();
    view.unmount();
    host.remove();
  });

  it('closes when the reader presses or moves the focus outside, and stays for a press inside', () => {
    const { menu, trigger, getByText } = show();
    fireEvent.pointerDown(menu()!);
    expect(menu()).not.toBeNull();
    fireEvent.pointerDown(getByText('outside'));
    expect(menu()).toBeNull();
    fireEvent.click(trigger);
    fireEvent.focusIn(getByText('outside'));
    expect(menu()).toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });
});
