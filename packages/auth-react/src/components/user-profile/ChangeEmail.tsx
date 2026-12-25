'use client';
import { ChangeEmailByCode } from './ChangeEmailByCode';
import { ChangeEmailByLink } from './ChangeEmailByLink';
import type { FirstLoad } from './EmailSection';

export type ChangeEmailProps = { email: string | null | undefined; byCode: boolean };

/** The form behind the email row, loaded on demand with its texts. */
export function ChangeEmail({ email, byCode, ...firstLoad }: ChangeEmailProps & FirstLoad) {
  if (byCode) return <ChangeEmailByCode email={email} {...firstLoad} />;
  return email ? <ChangeEmailByLink email={email} /> : null;
}
