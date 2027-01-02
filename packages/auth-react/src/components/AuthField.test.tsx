// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { AuthField } from './AuthField';

afterEach(cleanup);

it('gives two fields of one kind their own readable ids, keeps the labels and sets no name', () => {
  render(<>
    <AuthField field="email" label="First" type="email" />
    <AuthField field="email" label="Second" type="email" />
  </>);
  const fields = [screen.getByLabelText('First'), screen.getByLabelText('Second')];
  expect(fields.every((field) => /.-email$/.test(field.id))).toBe(true);
  expect(fields[0]!.id).not.toBe(fields[1]!.id);
  expect(fields.some((field) => field.hasAttribute('name') || field.hasAttribute('field'))).toBe(false);
});
