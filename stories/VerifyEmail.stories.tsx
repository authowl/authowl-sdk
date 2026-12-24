import type { Meta, StoryObj } from '@storybook/react-vite';
import React from 'react';
import { expect, userEvent, within } from 'storybook/test';
import { PasskeyManager, SignIn, UserProfile, VerifyEmail, VerificationPending } from '@authowl/react';
import { expectStoryMatrix } from './matrix';
import { card } from './surface';
import { slot } from '@authowl/react';

const meta = {
  title: 'Conversion/VerifyEmail',
  component: VerifyEmail,
  parameters: { authowl: { signedIn: false } },
  render: (args) => (
    <div style={card}>
      <VerifyEmail {...args} />
    </div>
  ),
} satisfies Meta<typeof VerifyEmail>;

export default meta;
type Story = StoryObj<typeof meta>;

// The landing page reads its outcome from the URL: with no `?error=` present the
// address is confirmed and the success confirmation renders. (No `redirectTo` is
// passed, so the story stays on the confirmation instead of navigating away.)
export const Success: Story = {
  play: async ({ canvasElement }) => {
    await expectStoryMatrix(canvasElement);
    const canvas = within(canvasElement);
    await expect(canvas.findByTestId('verify-success')).resolves.toBeTruthy();
  },
};


export const OwnershipCode: Story = {
  render: () => <div className={`${slot('card')} ${slot('auth-card')}`}>
    <VerificationPending email="mona@example.test" method="code" />
  </div>,
  play: async ({ canvasElement }) => {
    await expectStoryMatrix(canvasElement);
    await within(canvasElement).findByTestId('verify-code-pending');
  },
};

// The stories below have no pixel baseline yet. `!test` keeps them out of the
// screenshot run until baselines are approved; drop the tag in that same change.
const NO_BASELINE = ['!test'];

/** The link did not work, so the page offers a code. It reads its outcome from the URL. */
export const FailedLink: Story = {
  tags: NO_BASELINE,
  beforeEach: () => {
    const before = window.location.href;
    const failed = new URL(before);
    failed.searchParams.set('error', 'INVALID_TOKEN');
    window.history.replaceState(null, '', failed);
    return () => window.history.replaceState(null, '', before);
  },
  play: async ({ canvasElement }) => {
    await expectStoryMatrix(canvasElement);
    await within(canvasElement).findByTestId('verify-code-send');
  },
};

export const EmailRowUnverified: Story = {
  tags: NO_BASELINE,
  parameters: { authowl: { signedIn: true, email: 'unverified' } },
  render: () => <div style={{ maxWidth: 920, margin: '0 auto' }}><UserProfile defaultSection="email" /></div>,
};

export const SocialUnverified: Story = {
  tags: NO_BASELINE,
  parameters: { authowl: { signedIn: true, email: 'unverified' } },
  render: () => <div style={{ maxWidth: 920, margin: '0 auto' }}><UserProfile defaultSection="social" /></div>,
};

export const PasskeysUnverified: Story = {
  tags: NO_BASELINE,
  parameters: { authowl: { signedIn: true, email: 'unverified', passkeyReachable: true } },
  render: () => <div style={card}><PasskeyManager /></div>,
};

export const PasskeysPhoneUser: Story = {
  tags: NO_BASELINE,
  parameters: { authowl: { signedIn: true, email: 'none', passkeyReachable: true, noPasskeys: true } },
  render: () => <div style={card}><PasskeyManager /></div>,
};

export const SpentCode: Story = {
  tags: NO_BASELINE,
  parameters: { authowl: { invalidCode: true } },
  render: () => <div style={card}><VerificationPending email="mona@example.test" method="code" /></div>,
};

export const SignInUnverified: Story = {
  tags: NO_BASELINE,
  parameters: { authowl: { email: 'unverified', passkeyReachable: true } },
  render: () => <SignIn />,
  play: ({ canvasElement }) => openCodeStep(canvasElement),
};

/** Sign in with an unverified email, up to the code step. */
async function openCodeStep(canvasElement: HTMLElement) {
  const form = await within(canvasElement).findByTestId('signin-form');
  await userEvent.type(form.querySelector('input[type="email"]')!, 'mona@example.test');
  await userEvent.type(form.querySelector('input[type="password"]')!, 'preview only');
  await userEvent.click(form.querySelector('button[type="submit"]')!);
  await within(canvasElement).findByTestId('verify-code-send');
}

async function acceptCode(canvasElement: HTMLElement) {
  await openCodeStep(canvasElement);
  const card = within(canvasElement);
  await userEvent.click((await card.findByTestId('verify-code-send')).querySelector('button[type="submit"]')!);
  const code = (await card.findByTestId('verify-code-pending')).querySelector('input')!;
  await userEvent.type(code, '123456');
}

/** The code was accepted, but the password does not open the account. */
export const ResetAfterCode: Story = {
  tags: NO_BASELINE,
  parameters: { authowl: { email: 'unverified', signInAfterCode: 'wrong-password' } },
  render: () => <SignIn resetPasswordUrl="https://app.example.test/reset" />,
  play: async ({ canvasElement }) => {
    await acceptCode(canvasElement);
    await within(canvasElement).findByTestId('verify-reset-needed');
  },
};

/** The code was accepted, and the sign-in after it can be tried again. */
export const RetryAfterCode: Story = {
  tags: NO_BASELINE,
  parameters: { authowl: { email: 'unverified', signInAfterCode: 'rate-limited' } },
  render: () => <SignIn />,
  play: async ({ canvasElement }) => {
    await acceptCode(canvasElement);
    await within(canvasElement).findByRole('alert');
  },
};
