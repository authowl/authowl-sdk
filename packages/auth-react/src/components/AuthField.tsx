'use client';
import * as React from 'react';
import { useSlot } from '../elements';

type AuthInputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'id' | 'name'> & {
  /** What the field holds, such as `email`. It ends the field's id, which browsers and password managers read. */
  field: string;
};

/**
 * A text input with a unique id. It has no `name` on purpose: a named field of
 * a form submitted before the page's script runs would be sent to that page.
 */
export function AuthInput({ field, ...props }: AuthInputProps) {
  const slot = useSlot();
  return <input className={slot('ba-input')} {...props} id={`${React.useId()}-${field}`} />;
}

/** The shared input inside its label. */
export function AuthField({ label, ...props }: AuthInputProps & { label: React.ReactNode }) {
  const slot = useSlot();
  return <label className={slot('ba-label')}>{label}<AuthInput {...props} /></label>;
}
