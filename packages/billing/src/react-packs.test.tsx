// @vitest-environment jsdom
import type { AuthOwlClient } from '@authowl/core';
import { act } from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePacks, type UsePacksResult } from './react-commerce';
import {
  deferred,
  makeCore,
  ok,
  PACK,
  PACK_LIST,
  settle,
  type WireReply,
} from './test-fixtures';

let currentCore: AuthOwlClient;

vi.mock('@authowl/react', () => ({
  useAuthClient: () => currentCore,
  useAuth: () => ({ isLoaded: true, isSignedIn: false, userId: null }),
  useAuthOwlContext: () => ({ appearance: undefined }),
  useLocale: () => 'en',
  slot: (name: string) => `ao-${name}`,
}));

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

let latest: UsePacksResult;
let renders = 0;

function Probe({ currency }: { currency?: string }) {
  latest = usePacks({ currency });
  renders += 1;
  return (
    <output data-status={latest.status} data-error={latest.error?.code ?? ''}>
      {latest.packs.map((pack) => `${pack.sku}:${pack.prices.map((price) => price.currency).join('+')}`).join('|')}
    </output>
  );
}

function shown(view: ReturnType<typeof render>) {
  const output = view.container.querySelector('output')!;
  return {
    status: output.getAttribute('data-status'),
    error: output.getAttribute('data-error'),
    text: output.textContent,
  };
}

describe('usePacks', () => {
  it('loads the public Pack list without a session', async () => {
    const fixture = makeCore({ replies: [ok(PACK_LIST)] });
    currentCore = fixture.core;
    const view = render(<Probe />);
    expect(shown(view)).toEqual({ status: 'loading', error: '', text: '' });
    await act(async () => settle());
    expect(shown(view)).toEqual({ status: 'ready', error: '', text: 'starter:EGP|growth:EGP+USD' });
    expect(Object.keys(latest).sort()).toEqual(['error', 'packs', 'refresh', 'status']);
    expect(fixture.request.mock.calls.map(([path]) => path)).toEqual(['/billing/packs']);
    expect(fixture.sessionSubscribe).not.toHaveBeenCalled();
  });

  it('lists only the Packs priced in the chosen currency and follows a change', async () => {
    const fixture = makeCore({ replies: [ok(PACK_LIST)] });
    currentCore = fixture.core;
    const view = render(<Probe currency="USD" />);
    await act(async () => settle());
    expect(shown(view)).toMatchObject({ status: 'ready', text: 'growth:USD' });
    view.rerender(<Probe currency="EGP" />);
    // The list is already here, so the new currency shows at once.
    expect(shown(view)).toMatchObject({ status: 'ready', text: 'starter:EGP|growth:EGP' });
    await act(async () => settle());
    expect(shown(view)).toMatchObject({ status: 'ready', text: 'starter:EGP|growth:EGP' });
    view.rerender(<Probe currency="KWD" />);
    await act(async () => settle());
    expect(shown(view)).toMatchObject({ status: 'empty', text: '' });
    expect(fixture.request).toHaveBeenCalledOnce();
  });

  it('reports an environment without a billing connection', async () => {
    currentCore = makeCore({ replies: [
      ok({ status: 'not_connected', environment: 'sandbox', packs: [] }),
    ] }).core;
    const view = render(<Probe />);
    await act(async () => settle());
    expect(shown(view)).toMatchObject({ status: 'not_connected', text: '' });
  });

  it('reports an error, then recovers on refresh', async () => {
    const fixture = makeCore({ replies: [
      { status: 503, code: 'BILLING_UNAVAILABLE' },
      ok(PACK_LIST),
    ] });
    currentCore = fixture.core;
    const view = render(<Probe />);
    await act(async () => settle());
    expect(shown(view)).toEqual({ status: 'error', error: 'BILLING_UNAVAILABLE', text: '' });
    await act(async () => {
      await latest.refresh();
    });
    expect(shown(view)).toMatchObject({ status: 'ready', error: '' });
    expect(fixture.request).toHaveBeenCalledTimes(2);
  });

  it('keeps the list it has when a later refresh fails', async () => {
    let now = 1_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const fixture = makeCore({ replies: [
      ok(PACK_LIST),
      { status: 429, code: 'RATE_LIMITED', retryAfterSeconds: 4 },
    ] });
    currentCore = fixture.core;
    const view = render(<Probe />);
    await act(async () => settle());
    now += 60_000;
    // The same failure contract as usePricing().refresh(): it rejects.
    let failure: unknown;
    await act(async () => {
      failure = await latest.refresh().catch((error: unknown) => error);
    });
    expect(failure).toMatchObject({ name: 'BillingRequestError', status: 429, code: 'RATE_LIMITED' });
    expect(shown(view)).toMatchObject({ status: 'ready', error: 'RATE_LIMITED' });
    expect(latest.error?.retryAfterSeconds).toBe(4);
    expect(latest.packs).toHaveLength(2);
  });

  it('refreshes with a function captured before the currency changed', async () => {
    let now = 1_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const fixture = makeCore({ replies: [ok({ ...PACK_LIST, packs: [PACK] }), ok(PACK_LIST)] });
    currentCore = fixture.core;
    const view = render(<Probe currency="USD" />);
    await act(async () => settle());
    expect(shown(view)).toMatchObject({ status: 'ready', text: 'growth:USD' });
    const refreshUnderUsd = latest.refresh;
    view.rerender(<Probe currency="EGP" />);
    expect(shown(view)).toMatchObject({ status: 'ready', text: 'growth:EGP' });
    now += 60_000;
    await act(async () => {
      await refreshUnderUsd();
    });
    expect(shown(view)).toMatchObject({ status: 'ready', error: '', text: 'starter:EGP|growth:EGP' });
    expect(fixture.request).toHaveBeenCalledTimes(2);
  });

  it('shares one list, so a refresh in one component updates every other', async () => {
    let now = 1_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const fixture = makeCore({ replies: [ok({ ...PACK_LIST, packs: [PACK] }), ok(PACK_LIST)] });
    currentCore = fixture.core;
    const egp = render(<Probe currency="EGP" />);
    const all = render(<Probe />);
    await act(async () => settle());
    expect(shown(egp)).toMatchObject({ status: 'ready', text: 'growth:EGP' });
    expect(shown(all)).toMatchObject({ status: 'ready', text: 'growth:EGP+USD' });
    expect(fixture.request).toHaveBeenCalledOnce();
    now += 60_000;
    await act(async () => {
      await latest.refresh();
    });
    expect(shown(egp)).toMatchObject({ status: 'ready', text: 'starter:EGP|growth:EGP' });
    expect(shown(all)).toMatchObject({ status: 'ready', text: 'starter:EGP|growth:EGP+USD' });
    expect(fixture.request).toHaveBeenCalledTimes(2);
  });

  it('keeps the same Packs and does not render again on a refresh the cache answers', async () => {
    const fixture = makeCore({ replies: [ok(PACK_LIST)] });
    currentCore = fixture.core;
    render(<Probe currency="USD" />);
    await act(async () => settle());
    const before = { result: latest, packs: latest.packs, renders };
    await act(async () => {
      await latest.refresh();
    });
    expect(latest).toBe(before.result);
    expect(latest.packs).toBe(before.packs);
    expect(renders).toBe(before.renders);
    expect(fixture.request).toHaveBeenCalledOnce();
  });

  it('reports an invalid currency as an error without a request', async () => {
    const fixture = makeCore({ replies: [ok(PACK_LIST)] });
    currentCore = fixture.core;
    const view = render(<Probe currency="egp" />);
    await act(async () => settle());
    expect(shown(view)).toMatchObject({ status: 'error', text: '' });
    expect(latest.error?.status).toBeNull();
    expect(fixture.request).not.toHaveBeenCalled();
  });

  it('drops an answer that arrives after the currency changed or the hook unmounted', async () => {
    const pending = deferred<WireReply>();
    const fixture = makeCore({ handler: () => pending.promise });
    currentCore = fixture.core;
    const view = render(<Probe currency="USD" />);
    view.rerender(<Probe currency="EGP" />);
    await act(async () => {
      pending.resolve(ok({ ...PACK_LIST, packs: [PACK] }));
      await settle();
    });
    expect(shown(view)).toMatchObject({ status: 'ready', text: 'growth:EGP' });
    expect(fixture.request).toHaveBeenCalledOnce();

    // A slower answer for the client it replaced never unseats the current one.
    const slow = deferred<WireReply>();
    currentCore = makeCore({ handler: () => slow.promise }).core;
    const swapped = render(<Probe />);
    currentCore = makeCore({ replies: [ok(PACK_LIST)] }).core;
    swapped.rerender(<Probe />);
    await act(async () => settle());
    expect(shown(swapped)).toMatchObject({ status: 'ready', text: 'starter:EGP|growth:EGP+USD' });
    await act(async () => {
      slow.resolve(ok({ ...PACK_LIST, packs: [PACK] }));
      await settle();
    });
    expect(shown(swapped)).toMatchObject({ status: 'ready', text: 'starter:EGP|growth:EGP+USD' });

    const late = deferred<WireReply>();
    currentCore = makeCore({ handler: () => late.promise }).core;
    const second = render(<Probe />);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    second.unmount();
    await act(async () => {
      late.resolve(ok(PACK_LIST));
      await settle();
    });
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});
