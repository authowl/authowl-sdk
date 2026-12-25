import type { Meta, StoryObj } from '@storybook/react-vite';
import React from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { UserProfile } from '@authowl/react';

/** The email row where users change their email with typed codes. */
const meta = {
  title: 'Account/ChangeEmail',
  component: UserProfile,
  parameters: { authowl: { signedIn: true, emailChange: 'on' } },
  render: () => <div style={{ maxWidth: 920, margin: '0 auto' }}><UserProfile defaultSection="email" /></div>,
} satisfies Meta<typeof UserProfile>;

export default meta;
type Story = StoryObj<typeof meta>;

const form = (canvasElement: HTMLElement) => within(canvasElement).findByTestId('change-email');
async function submitAddress(canvasElement: HTMLElement) {
  const step = await form(canvasElement);
  await userEvent.type(step.querySelector('input[type="email"]')!, 'mona.ali@new-studio.example');
  await userEvent.click(step.querySelector('button[type="submit"]')!);
  await within(canvasElement).findByRole('textbox');
}
async function typeCode(canvasElement: HTMLElement, code: string) {
  const step = await form(canvasElement);
  for (let tries = 0; tries < 50 && !step.querySelector('input[autocomplete="one-time-code"]'); tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  await userEvent.type(step.querySelector('input[autocomplete="one-time-code"]')!, code);
}
async function reachNewCode(canvasElement: HTMLElement) {
  await submitAddress(canvasElement);
  await typeCode(canvasElement, '123456');
  await within(canvasElement).findByText((_text, node) => node?.getAttribute('data-stage') === 'new');
}

export const NewAddress: Story = {};
export const CodeFromCurrentAddress: Story = { play: ({ canvasElement }) => submitAddress(canvasElement) };
export const CodeFromNewAddress: Story = { play: ({ canvasElement }) => reachNewCode(canvasElement) };
export const AskedAgain: Story = {
  play: async ({ canvasElement }) => {
    await reachNewCode(canvasElement);
    // The form's buttons: verify, send again, use a different email.
    const step = await form(canvasElement);
    await userEvent.click(step.querySelectorAll('button')[1]!);
    await waitFor(() => expect(step.querySelectorAll('[role="status"]')).toHaveLength(2));
  },
};
export const Changed: Story = {
  play: async ({ canvasElement }) => {
    await reachNewCode(canvasElement);
    await typeCode(canvasElement, '654321');
    await within(canvasElement).findByTestId('email-changed');
  },
};
export const AddFirstEmail: Story = { parameters: { authowl: { signedIn: true, emailChange: 'on', email: 'none' } } };

const refused = (emailChange: string) => ({ authowl: { signedIn: true, emailChange } });
const refusal = (canvasElement: HTMLElement) => within(canvasElement).findByRole('alert');
async function refuseAddress(canvasElement: HTMLElement) {
  await submitAddress(canvasElement);
  await refusal(canvasElement);
}
export const ManagedByCompany: Story = {
  parameters: refused('managed'), play: ({ canvasElement }) => refuseAddress(canvasElement),
};
export const SignInAgain: Story = {
  parameters: refused('not-fresh'), play: ({ canvasElement }) => refuseAddress(canvasElement),
};
export const SpentCode: Story = {
  parameters: refused('spent-code'),
  play: async ({ canvasElement }) => {
    await submitAddress(canvasElement);
    await typeCode(canvasElement, '000000');
    await refusal(canvasElement);
  },
};
export const WrongCode: Story = {
  parameters: refused('wrong-code'),
  play: async ({ canvasElement }) => {
    await reachNewCode(canvasElement);
    await typeCode(canvasElement, '000000');
    await refusal(canvasElement);
  },
};
export const StartAgain: Story = {
  parameters: refused('expired'),
  play: async ({ canvasElement }) => {
    await reachNewCode(canvasElement);
    await typeCode(canvasElement, '654321');
    await refusal(canvasElement);
  },
};
