'use client';
import * as React from 'react';
import { useSlot } from '../elements';
import { useT } from '../i18n';

/**
 * Says that the email is verified, where the code step was. Accepting the code
 * removes the field that had focus, so focus lands here, next to whatever
 * replaced the step; a user who already moved on keeps their place.
 */
export function VerifiedNotice({ children, testId }: { children?: React.ReactNode; testId?: string }) {
  const slot = useSlot();
  const t = useT();
  const notice = React.useRef<HTMLParagraphElement>(null);
  React.useEffect(() => {
    if (document.activeElement === document.body) notice.current?.focus();
  }, []);
  return (
    <p ref={notice} tabIndex={-1} className={slot('ba-success')} role="status" data-testid={testId}>
      {children ?? t('verifyCode.done')}
    </p>
  );
}
