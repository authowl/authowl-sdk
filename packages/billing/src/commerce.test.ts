// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BILLING_SDK_POLICY,
  BillingRequestError,
  createBillingClient,
  type BillingClient,
} from './index';
import {
  deferred,
  makeCore,
  NOW,
  ok,
  PACK,
  PACK_EGP_ONLY,
  PACK_LIST,
  PACK_PRICE_USD,
  settle,
  type WireReply,
} from './test-fixtures';

const CATALOG = {
  status: 'ok',
  environment: 'sandbox',
  customerType: 'user',
  defaultCurrency: 'USD',
  currencies: ['USD'],
  providers: { USD: 'stripe' },
  products: [{
    id: 'pro',
    name: 'Pro',
    prices: [{
      currency: 'USD',
      amount: 2_500,
      exponent: 2,
      interval: 'month',
      intervalCount: 1,
      kind: 'fixed_recurring',
      hasUsage: false,
    }],
    features: [],
  }],
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('billing commerce client', () => {
  it('caches a catalog, exposes snapshots and refetches after the stale boundary', async () => {
    const fixture = makeCore({ replies: [ok(CATALOG), ok(CATALOG)] });
    const billing = createBillingClient(fixture.core);
    const listener = vi.fn();
    const unsubscribe = billing.subscribeCatalog(listener);
    expect(billing.getCatalogSnapshot()).toEqual({
      status: 'idle', catalog: null, error: null,
    });

    const first = billing.products();
    expect(billing.getCatalogSnapshot().status).toBe('loading');
    await expect(first).resolves.toEqual(CATALOG);
    expect(billing.getCatalogSnapshot()).toMatchObject({ status: 'ready', catalog: CATALOG });
    await billing.products();
    expect(fixture.request).toHaveBeenCalledTimes(1);

    vi.setSystemTime(NOW + BILLING_SDK_POLICY.catalogStaleAfterMs);
    await billing.products();
    expect(fixture.request).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenCalledTimes(4);
    unsubscribe();
  });

  it('joins concurrent catalog reads and publishes a safe error snapshot', async () => {
    const pending = deferred<WireReply>();
    const fixture = makeCore({ handler: () => pending.promise });
    const billing = createBillingClient(fixture.core);
    const first = billing.products();
    const second = billing.products();
    expect(second).toBe(first);
    pending.resolve({ status: 503, code: 'BILLING_UNAVAILABLE', retryAfterSeconds: 5 });
    await expect(first).rejects.toBeInstanceOf(BillingRequestError);
    expect(billing.getCatalogSnapshot()).toMatchObject({
      status: 'error',
      catalog: null,
      error: { status: 503, code: 'BILLING_UNAVAILABLE', retryAfterSeconds: 5 },
    });
  });

  it('folds pending checkout replies and posts the same fields each time', async () => {
    const replies = [
      ...Array.from({ length: BILLING_SDK_POLICY.checkoutPendingRetries }, () => ok({
        status: 'pending', retryAfterSeconds: 3,
      })),
      ok({ status: 'redirect', url: 'https://checkout.example.test/pay', productId: 'pro', currency: 'USD', expiresAt: '2026-11-16T12:00:00.000Z' }),
    ];
    const fixture = makeCore({ replies });
    const billing = createBillingClient(fixture.core);
    const checkout = billing.checkout({ productId: 'pro', currency: 'USD', returnPath: '/plans' });
    await vi.runAllTimersAsync();
    await expect(checkout).resolves.toMatchObject({ status: 'redirect' });
    expect(fixture.request).toHaveBeenCalledTimes(4);
    for (const [path, request] of fixture.request.mock.calls) {
      expect(path).toBe('/billing/checkout');
      expect(request).toMatchObject({
        method: 'POST',
        body: { productId: 'pro', currency: 'USD', returnPath: '/plans' },
        timeoutMs: BILLING_SDK_POLICY.checkoutTimeoutMs,
      });
    }
  });

  it('stops after the configured pending retries and drops response details', async () => {
    const fixture = makeCore({ replies: Array.from(
      { length: BILLING_SDK_POLICY.checkoutPendingRetries + 1 },
      () => ok({ status: 'pending', retryAfterSeconds: 1 }),
    ) });
    const billing = createBillingClient(fixture.core);
    const checkout = billing.checkout({ productId: 'pro', currency: 'USD' });
    await vi.runAllTimersAsync();
    await expect(checkout).resolves.toEqual({ status: 'pending' });
    expect(fixture.request).toHaveBeenCalledTimes(
      BILLING_SDK_POLICY.checkoutPendingRetries + 1,
    );
  });

  it('returns one in flight promise per product and currency without caching results', async () => {
    const pending = deferred<WireReply>();
    const fixture = makeCore({
      handler: vi.fn()
        .mockImplementationOnce(() => pending.promise)
        .mockResolvedValueOnce(ok({ status: 'active', productId: 'pro' })),
    });
    const billing = createBillingClient(fixture.core);
    const first = billing.checkout({ productId: 'pro', currency: 'USD' });
    const second = billing.checkout({ productId: 'pro', currency: 'USD' });
    expect(second).toBe(first);
    expect(fixture.request).toHaveBeenCalledOnce();
    pending.resolve(ok({ status: 'active', productId: 'pro' }));
    await first;
    await expect(billing.checkout({ productId: 'pro', currency: 'USD' }))
      .resolves.toEqual({ status: 'active', productId: 'pro' });
    expect(fixture.request).toHaveBeenCalledTimes(2);
  });

  it('mints a portal session without storing its result', async () => {
    const redirect = {
      status: 'redirect',
      url: 'https://portal.example.test/s/token',
      expiresAt: '2026-11-16T12:00:00.000Z',
    };
    const fixture = makeCore({ replies: [ok(redirect), ok(redirect)] });
    const billing = createBillingClient(fixture.core);
    await expect(billing.portal({ returnPath: '/account' })).resolves.toEqual(redirect);
    await expect(billing.portal()).resolves.toEqual(redirect);
    expect(fixture.request.mock.calls[0]).toEqual([
      '/billing/portal',
      expect.objectContaining({
        method: 'POST',
        body: { returnPath: '/account' },
        timeoutMs: BILLING_SDK_POLICY.portalTimeoutMs,
      }),
    ]);
    expect(fixture.request.mock.calls[1]![1].body).toEqual({});
  });

  it('adds subscription authority to the entitlement snapshot', async () => {
    const fixture = makeCore({ replies: [ok({
      status: 'ok',
      subject: { type: 'user', id: 'user-1' },
      source: 'snapshot',
      fetchedAt: '2026-11-16T12:00:00.000Z',
      entitlements: [],
      subscription: {
        productId: 'pro',
        status: 'active',
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
      },
      canManage: true,
    })] });
    const billing = createBillingClient(fixture.core);
    const unsubscribe = billing.subscribe(vi.fn());
    await settle();
    expect(billing.getSnapshot()).toMatchObject({
      subscription: { productId: 'pro', status: 'active' },
      canManage: true,
    });
    unsubscribe();
  });
});

describe('billing Pack list client', () => {
  it('reads the public Pack list once and caches it for 60 seconds', async () => {
    const fixture = makeCore({ replies: [ok(PACK_LIST), ok({ ...PACK_LIST, packs: [PACK] })] });
    const billing = createBillingClient(fixture.core);

    await expect(billing.packs()).resolves.toEqual(PACK_LIST);
    expect(fixture.request).toHaveBeenCalledTimes(1);
    expect(fixture.request.mock.calls[0]).toEqual([
      '/billing/packs',
      expect.objectContaining({
        method: 'GET',
        timeoutMs: BILLING_SDK_POLICY.requestTimeoutMs,
        maxResponseBytes: BILLING_SDK_POLICY.catalogMaxResponseBytes,
      }),
    ]);
    expect(fixture.request.mock.calls[0]![1]).not.toHaveProperty('body');

    expect(BILLING_SDK_POLICY.packsStaleAfterMs).toBe(60_000);
    vi.setSystemTime(NOW + BILLING_SDK_POLICY.packsStaleAfterMs - 1);
    await expect(billing.packs()).resolves.toEqual(PACK_LIST);
    await expect(billing.packs({ currency: 'USD' })).resolves.toMatchObject({ packs: [{ sku: 'growth' }] });
    expect(fixture.request).toHaveBeenCalledTimes(1);

    vi.setSystemTime(NOW + BILLING_SDK_POLICY.packsStaleAfterMs);
    await expect(billing.packs()).resolves.toEqual({ ...PACK_LIST, packs: [PACK] });
    expect(fixture.request).toHaveBeenCalledTimes(2);
  });

  it('joins concurrent reads, with and without a currency, into one request', async () => {
    const pending = deferred<WireReply>();
    const fixture = makeCore({ handler: () => pending.promise });
    const billing = createBillingClient(fixture.core);
    const first = billing.packs();
    const second = billing.packs();
    const egp = billing.packs({ currency: 'EGP' });
    const usd = billing.packs({ currency: 'USD' });
    expect(second).toBe(first);
    expect(fixture.request).toHaveBeenCalledOnce();
    pending.resolve(ok(PACK_LIST));
    await expect(first).resolves.toEqual(PACK_LIST);
    await expect(egp).resolves.toMatchObject({ packs: [{ sku: 'starter' }, { sku: 'growth' }] });
    await expect(usd).resolves.toMatchObject({ packs: [{ sku: 'growth' }] });
    expect(fixture.request).toHaveBeenCalledOnce();
  });

  it('filters by currency as the server does: priced Packs only, each with that one price', async () => {
    const fixture = makeCore({ replies: [ok(PACK_LIST)] });
    const billing = createBillingClient(fixture.core);
    const usd = await billing.packs({ currency: 'USD' });
    expect(usd).toEqual({
      status: 'ok',
      environment: 'sandbox',
      packs: [{ ...PACK, prices: [PACK_PRICE_USD] }],
    });
    expect(Object.isFrozen(usd)).toBe(true);
    expect(Object.isFrozen(usd.packs)).toBe(true);
    expect(Object.isFrozen(usd.packs[0])).toBe(true);
    expect(Object.isFrozen(usd.packs[0]!.prices)).toBe(true);
    await expect(billing.packs({ currency: 'EGP' })).resolves.toMatchObject({
      packs: [
        { sku: PACK_EGP_ONLY.sku, prices: [{ currency: 'EGP' }] },
        { sku: PACK.sku, prices: [{ currency: 'EGP' }] },
      ],
    });
    await expect(billing.packs({ currency: 'KWD' })).resolves.toEqual({
      status: 'ok', environment: 'sandbox', packs: [],
    });
    // The unfiltered list still carries every price.
    await expect(billing.packs()).resolves.toEqual(PACK_LIST);
    expect(fixture.request).toHaveBeenCalledOnce();
  });

  it.each(['egp', 'EG', 'EGPX', '', 42])('rejects the currency %j before any request', async (currency) => {
    const fixture = makeCore({ replies: [ok(PACK_LIST)] });
    const billing = createBillingClient(fixture.core);
    await expect(billing.packs({ currency: currency as string })).rejects.toBeInstanceOf(TypeError);
    expect(fixture.request).not.toHaveBeenCalled();
  });

  it('normalizes a failure, caches nothing from it and reads again on the next call', async () => {
    const fixture = makeCore({ replies: [
      { status: 429, code: 'RATE_LIMITED', retryAfterSeconds: 7, requestId: 'req-1' },
      ok(PACK_LIST),
    ] });
    const billing = createBillingClient(fixture.core);
    const error = await billing.packs({ currency: 'EGP' }).catch((value: unknown) => value);
    expect(error).toBeInstanceOf(BillingRequestError);
    expect(error).toMatchObject({
      status: 429, code: 'RATE_LIMITED', retryAfterSeconds: 7, requestId: 'req-1',
    });
    await expect(billing.packs()).resolves.toEqual(PACK_LIST);
    expect(fixture.request).toHaveBeenCalledTimes(2);
  });

  it('fails only the response that carries an unknown tax behavior', async () => {
    const fixture = makeCore({ replies: [
      ok({ ...PACK_LIST, packs: [{ ...PACK, prices: [{ ...PACK_PRICE_USD, taxBehavior: 'reverse' }] }] }),
      ok(PACK_LIST),
    ] });
    const billing = createBillingClient(fixture.core);
    await expect(billing.packs()).rejects.toMatchObject({
      name: 'BillingRequestError', status: null,
    });
    await expect(billing.packs()).resolves.toEqual(PACK_LIST);
  });

  it('publishes the list it read, and keeps it when a later read fails', async () => {
    const pending = deferred<WireReply>();
    const replies = [pending.promise, Promise.resolve<WireReply>({ status: 503, code: 'BILLING_UNAVAILABLE' })];
    const fixture = makeCore({ handler: () => replies.shift()! });
    const billing = createBillingClient(fixture.core);
    const listener = vi.fn();
    const unsubscribe = billing.subscribeCatalog(listener);
    const idle = billing.getPacksSnapshot();
    expect(idle).toEqual({ status: 'idle', list: null, error: null });
    expect(Object.isFrozen(idle)).toBe(true);

    const request = billing.packs({ currency: 'USD' });
    expect(billing.getPacksSnapshot()).toEqual({ status: 'loading', list: null, error: null });
    expect(listener).toHaveBeenCalledTimes(1);
    pending.resolve(ok(PACK_LIST));
    await request;
    const ready = billing.getPacksSnapshot();
    // The snapshot holds the whole list, whatever currency a caller asked for.
    expect(ready).toEqual({ status: 'ready', list: PACK_LIST, error: null });
    expect(billing.getPacksSnapshot()).toBe(ready);
    expect(listener).toHaveBeenCalledTimes(2);

    // A read the cache answers publishes nothing.
    await billing.packs();
    expect(billing.getPacksSnapshot()).toBe(ready);
    expect(listener).toHaveBeenCalledTimes(2);

    vi.setSystemTime(NOW + BILLING_SDK_POLICY.packsStaleAfterMs);
    await expect(billing.packs()).rejects.toMatchObject({ status: 503 });
    expect(billing.getPacksSnapshot()).toMatchObject({
      status: 'error',
      list: PACK_LIST,
      error: { status: 503, code: 'BILLING_UNAVAILABLE' },
    });
    expect(listener).toHaveBeenCalledTimes(4);
    unsubscribe();
  });

  it('keeps a stale list out of the pricing catalog and the catalog out of the list', async () => {
    const fixture = makeCore({ handler: async (path) => (
      path === '/billing/packs' ? ok(PACK_LIST) : ok(CATALOG)
    ) });
    const billing = createBillingClient(fixture.core);
    await expect(billing.products()).resolves.toEqual(CATALOG);
    const catalogSnapshot = billing.getCatalogSnapshot();
    await expect(billing.packs()).resolves.toEqual(PACK_LIST);
    // Reading the Pack list leaves the catalog snapshot the same object.
    expect(billing.getCatalogSnapshot()).toBe(catalogSnapshot);
    expect(billing.getCatalogSnapshot().catalog).toEqual(CATALOG);
    expect(billing.getPacksSnapshot().list).toEqual(PACK_LIST);
    expect(fixture.request.mock.calls.map(([path]) => path))
      .toEqual(['/billing/products', '/billing/packs']);
  });

  it('registers one client per core client under the v3 registry key', () => {
    const fixture = makeCore();
    const billing = createBillingClient(fixture.core);
    expect(createBillingClient(fixture.core)).toBe(billing);
    expect(typeof billing.packs).toBe('function');
    expect(typeof billing.getPacksSnapshot).toBe('function');
    const registries = globalThis as unknown as Record<symbol, WeakMap<object, unknown> | undefined>;
    expect(registries[Symbol.for('authowl.billing.clients.v3')]?.get(fixture.core)).toBe(billing);
    expect(registries[Symbol.for('authowl.billing.clients.v2')]).toBeUndefined();
  });
});

function forbiddenParameterTypeAssertions(billing: BillingClient): void {
  // @ts-expect-error a Pack is bought from the application's server.
  void billing.createPackPurchase;
  // @ts-expect-error the Pack list takes a currency and nothing else.
  void billing.packs({ currency: 'EGP', includeUnlisted: true });
  // @ts-expect-error environment is selected by the publishable key.
  void billing.checkout({ productId: 'pro', currency: 'USD', environment: 'live' });
  // @ts-expect-error sandbox is not a checkout parameter.
  void billing.checkout({ productId: 'pro', currency: 'USD', sandbox: true });
  // @ts-expect-error live is not a checkout parameter.
  void billing.checkout({ productId: 'pro', currency: 'USD', live: true });
  // @ts-expect-error price is selected by product and currency on the server.
  void billing.checkout({ productId: 'pro', currency: 'USD', price: 25 });
  // @ts-expect-error amount is selected by product and currency on the server.
  void billing.checkout({ productId: 'pro', currency: 'USD', amount: 2_500 });
  // @ts-expect-error idempotency keys are created and stored by the server.
  void billing.checkout({ productId: 'pro', currency: 'USD', idempotencyKey: 'not-client-owned' });
}

void forbiddenParameterTypeAssertions;
