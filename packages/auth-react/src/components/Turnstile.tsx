'use client';
import { useSlot } from '../elements';
import * as React from 'react';
import type { CaptchaAdapter, CaptchaApi, CaptchaWidgetId } from './captcha-providers';
import { captchaTheme } from './captcha-theme';

export const LOCAL_TURNSTILE_TEST_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';

export type TurnstileApi = CaptchaApi;

export async function loadTurnstile(): Promise<{
  api: CaptchaApi;
  adapter: CaptchaAdapter;
}> {
  const [{ loadCaptcha }, { CAPTCHA_ADAPTERS }] = await Promise.all([
    import('./captcha-loader'),
    import('./captcha-providers'),
  ]);
  const adapter = CAPTCHA_ADAPTERS.turnstile;
  return { api: await loadCaptcha(adapter), adapter };
}

export function Turnstile({
  siteKey,
  theme,
  onToken,
  onUnavailable,
}: {
  siteKey: string | null;
  /** The chosen theme. A change draws the check again; what it is drawn in comes from the page. */
  theme: string | undefined;
  onToken: (token: string | null) => void;
  onUnavailable: () => void;
}) {
  const slot = useSlot();
  const container = React.useRef<HTMLDivElement>(null);
  const callbacks = React.useRef({ onToken, onUnavailable });
  callbacks.current = { onToken, onUnavailable };

  React.useEffect(() => {
    callbacks.current.onToken(null);
    if (!siteKey) {
      callbacks.current.onToken(LOCAL_TURNSTILE_TEST_TOKEN);
      return;
    }

    let active = true;
    let widget: { api: CaptchaApi; adapter: CaptchaAdapter; id: CaptchaWidgetId } | null = null;
    void loadTurnstile()
      .then(({ api, adapter }) => {
        if (!active || !container.current) return;
        const id = api.render(container.current, {
          sitekey: siteKey,
          theme: captchaTheme(container.current.closest<HTMLElement>('.authowl-root')),
          size: 'flexible',
          callback: (token) => callbacks.current.onToken(token),
          'expired-callback': () => callbacks.current.onToken(null),
          'error-callback': () => {
            callbacks.current.onToken(null);
            callbacks.current.onUnavailable();
          },
        });
        widget = { api, adapter, id };
      })
      .catch(() => {
        if (active) callbacks.current.onUnavailable();
      });

    return () => {
      active = false;
      if (widget) widget.adapter.teardown(widget.api, widget.id);
    };
  }, [siteKey, theme]);

  if (!siteKey) return null;
  return <div className={slot('ba-turnstile')} ref={container} data-testid="phoneotp-turnstile" />;
}
