import type { Meta, StoryObj } from '@storybook/react-vite';
import React from 'react';
import { expect, userEvent, within } from 'storybook/test';
import { UserButton } from '@authowl/react';
import { expectStoryMatrix } from './matrix';

const meta = {
  title: 'Account/UserButton',
  component: UserButton,
  render: () => (
    <div style={{ display: 'flex', justifyContent: 'flex-end', padding: 24, minHeight: 320 }}>
      <UserButton />
    </div>
  ),
} satisfies Meta<typeof UserButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const MenuOpen: Story = {
  play: async ({ canvasElement }) => {
    const button = within(await within(canvasElement).findByTestId('user-button'));
    const trigger = button.getByRole('button');
    await userEvent.click(trigger);
    await expectStoryMatrix(canvasElement);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const menu = document.getElementById(trigger.getAttribute('aria-controls')!)!.getBoundingClientRect();
    expect(menu.left).toBeGreaterThanOrEqual(0);
    expect(menu.right).toBeLessThanOrEqual(window.innerWidth);
  },
};

export const MenuOpenWithBadge: Story = {
  parameters: { authowl: { badge: true } },
  play: async (context) => {
    await MenuOpen.play!(context);
    const root = within(await within(context.canvasElement).findByTestId('user-button'));
    expect(root.getByTestId('authowl-badge')).toBeVisible();
  },
};
