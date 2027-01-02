// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

afterEach(() => {
  document.head.replaceChildren();
  Reflect.deleteProperty(window, 'turnstile');
  Reflect.deleteProperty(window, 'hcaptcha');
  Reflect.deleteProperty(window, 'grecaptcha');
  vi.resetModules();
});

describe('Turnstile', () => {
  /** Draws the check on a page of this theme and answers the themes it was drawn in. */
  async function drawnIn(theme: string, page?: { className?: string; colorScheme?: string }, next?: string) {
    const api = { render: vi.fn((_: HTMLElement, options: { theme: string }) => options.theme), execute: vi.fn(), remove: vi.fn() };
    Object.defineProperty(window, 'turnstile', { configurable: true, value: api });
    const { createElement } = await import('react');
    const { render, waitFor } = await import('@testing-library/react');
    const { Turnstile } = await import('./Turnstile');
    const draw = (value: string) => createElement('div', { className: page?.className },
      createElement('div', { className: 'authowl-root', 'data-authowl-theme': value, style: { colorScheme: page?.colorScheme } },
        createElement(Turnstile, { siteKey: 'site-key', theme: value, onToken: vi.fn(), onUnavailable: vi.fn() })));
    const view = render(draw(theme));
    await waitFor(() => expect(api.render).toHaveBeenCalledTimes(1));
    if (next) {
      view.rerender(draw(next));
      await waitFor(() => expect(api.render).toHaveBeenCalledTimes(2));
      expect(api.remove).toHaveBeenCalledTimes(1);
    }
    view.unmount();
    return api.render.mock.calls.map(([, options]) => options.theme);
  }

  it.each([
    ['dark', undefined, 'dark'],
    ['light', { className: 'dark' }, 'light'],
    ['system', undefined, 'auto'],
    ['inherit', { className: 'dark' }, 'dark'],
    ['inherit', { colorScheme: 'dark' }, 'dark'],
    ['inherit', { colorScheme: 'light dark' }, 'auto'],
    ['inherit', undefined, 'light'],
  ] as const)('with theme %s on page %o is drawn in %s', async (theme, page, drawn) => {
    expect(await drawnIn(theme, page)).toEqual([drawn]);
  });

  it('is drawn again when the theme changes', async () => {
    expect(await drawnIn('light', undefined, 'dark')).toEqual(['light', 'dark']);
  });
});

describe('captcha loader', () => {
  it('copies the host CSP nonce onto the provider script', async () => {
    const trusted = document.createElement('script');
    trusted.nonce = 'response-nonce';
    document.head.appendChild(trusted);
    const api = { render: vi.fn(), execute: vi.fn(), remove: vi.fn() };
    const { loadCaptcha } = await import('./captcha-loader');
    const { CAPTCHA_ADAPTERS } = await import('./captcha-providers');

    const loading = loadCaptcha(CAPTCHA_ADAPTERS.turnstile);
    const provider = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_URL}"]`)!;
    expect(provider.nonce).toBe('response-nonce');

    Object.defineProperty(window, 'turnstile', { configurable: true, value: api });
    provider.dispatchEvent(new Event('load'));
    await expect(loading).resolves.toBe(api);
  });

  it('removes a failed script so a later attempt can load a fresh copy', async () => {
    const { loadCaptcha } = await import('./captcha-loader');
    const { CAPTCHA_ADAPTERS } = await import('./captcha-providers');

    const first = loadCaptcha(CAPTCHA_ADAPTERS.turnstile);
    const failed = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_URL}"]`)!;
    failed.dispatchEvent(new Event('error'));
    await expect(first).rejects.toThrow('Turnstile failed to load');
    expect(failed.isConnected).toBe(false);

    const second = loadCaptcha(CAPTCHA_ADAPTERS.turnstile);
    const retry = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_URL}"]`)!;
    expect(retry).not.toBe(failed);
    retry.dispatchEvent(new Event('error'));
    await expect(second).rejects.toThrow('Turnstile failed to load');
  });

  it('waits briefly for a provider global published after the load event', async () => {
    const { loadCaptcha } = await import('./captcha-loader');
    const { CAPTCHA_ADAPTERS } = await import('./captcha-providers');
    const loading = loadCaptcha(CAPTCHA_ADAPTERS.hcaptcha);
    const provider = document.querySelector<HTMLScriptElement>(
      `script[src="${CAPTCHA_ADAPTERS.hcaptcha.scriptUrl}"]`,
    )!;
    const api = { render: vi.fn(), execute: vi.fn(), remove: vi.fn() };

    provider.dispatchEvent(new Event('load'));
    Object.defineProperty(window, 'hcaptcha', { configurable: true, value: api });

    await expect(loading).resolves.toBe(api);
  });

  it('does not resolve with a global that exists but cannot render yet', async () => {
    // reCAPTCHA's api.js synchronously publishes `window.grecaptcha = { ready }`
    // and fetches the real implementation from another host. Presence of the
    // global is therefore NOT readiness: resolving on it hands the caller a stub
    // whose `render` is undefined, and the first challenge of every page load
    // throws while a retry succeeds. Every other test here stubs a COMPLETE api,
    // which is exactly why none of them catch it.
    const { loadCaptcha } = await import('./captcha-loader');
    const { CAPTCHA_ADAPTERS } = await import('./captcha-providers');
    const adapter = CAPTCHA_ADAPTERS['recaptcha-v2'];

    const stub = { ready: vi.fn() } as unknown as Record<string, unknown>;
    Object.defineProperty(window, 'grecaptcha', { configurable: true, value: stub });

    const loading = loadCaptcha(adapter);
    const provider = document.querySelector<HTMLScriptElement>(
      `script[src="${adapter.scriptUrl}"]`,
    )!;
    provider.dispatchEvent(new Event('load'));

    // The stub is still all that exists; the loader must keep waiting.
    let settled = false;
    void loading.then(() => { settled = true; }, () => { settled = true; });
    await Promise.resolve();
    expect(settled).toBe(false);

    // gstatic fills in the same object a moment later, as it does in a browser.
    stub.render = vi.fn();
    stub.execute = vi.fn();
    stub.reset = vi.fn();

    await expect(loading).resolves.toBe(stub);
  });
});
