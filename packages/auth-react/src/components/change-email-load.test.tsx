// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { EmailSection } from './user-profile/EmailSection';

let loads = 0;
vi.mock('./user-profile/ChangeEmail', () => {
  loads += 1;
  throw new Error('this file did not load');
});
vi.mock('../i18n', async (importOriginal) => ({
  ...((await importOriginal()) as object),
  useT: () => (key: string) => key,
}));
vi.mock('../hooks', async (importOriginal) => ({
  ...((await importOriginal()) as object),
  useUser: () => ({ user: { id: 'u1', email: 'old@example.test', emailVerified: true } }),
}));

afterEach(cleanup);

it('says so when the form does not load, and the rest of the page stays; opening the row again loads it again', async () => {
  render(<><p>The page</p><EmailSection allowChange byCode /></>);
  const open = screen.queryByRole('button', { expanded: false });
  if (open) fireEvent.click(open);
  expect((await screen.findByRole('alert')).textContent).toBe('common.error.tryAgain');
  expect(screen.getByText('The page')).toBeTruthy();
  expect(loads).toBe(1);

  fireEvent.click(screen.getByRole('button', { expanded: true }));
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.click(screen.getByRole('button', { expanded: false }));
  await screen.findByRole('alert');
  expect(loads).toBe(2);
});
