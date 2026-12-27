import { describe, expect, it } from 'vitest';
import {
  PACK,
  PACK_LIST,
  PACK_PRICE_EGP,
  PACK_PURCHASE,
} from './test-fixtures';
import {
  decodeCheckoutResult,
  decodeEntitlementList,
  decodePackList,
  decodePackPurchase,
  decodePacks,
  decodePortalResult,
  decodePricingCatalog,
} from './wire';

const PRICE = {
  currency: 'USD',
  amount: 2_500,
  exponent: 2,
  interval: 'month',
  intervalCount: 1,
  kind: 'fixed_recurring',
  hasUsage: false,
};
const FEATURE = {
  feature: 'reports',
  name: 'Reports',
  kind: 'boolean',
  allowance: null,
  resetInterval: null,
};
const PRODUCT = {
  id: 'pro',
  name: 'Pro',
  prices: [PRICE],
  features: [FEATURE],
};
const CATALOG = {
  status: 'ok',
  environment: 'sandbox',
  customerType: 'user',
  defaultCurrency: 'USD',
  currencies: ['USD'],
  providers: { USD: 'stripe' },
  products: [PRODUCT],
};

describe('billing wire decoders', () => {
  it('decodes the catalog allowlist and drops unknown fields at every level', () => {
    const value = decodePricingCatalog({
      ...CATALOG,
      secret: 'drop',
      products: [{
        ...PRODUCT,
        internal: 'drop',
        prices: [{ ...PRICE, providerPriceId: 'drop' }],
        features: [{ ...FEATURE, rollover: true }],
      }],
    });
    expect(value).toEqual(CATALOG);
    expect(Object.keys(value)).toEqual([
      'status',
      'environment',
      'customerType',
      'defaultCurrency',
      'currencies',
      'providers',
      'products',
    ]);
    expect(Object.keys(value.products[0]!)).toEqual(['id', 'name', 'prices', 'features']);
  });

  it.each([
    ['catalog status', { ...CATALOG, status: 'future' }],
    ['environment', { ...CATALOG, environment: 'preview' }],
    ['customer type', { ...CATALOG, customerType: 'team' }],
    ['currency', { ...CATALOG, currencies: ['usd'] }],
    ['provider', { ...CATALOG, providers: { USD: 'Stripe Inc.' } }],
    ['price kind', { ...CATALOG, products: [{ ...PRODUCT, prices: [{ ...PRICE, kind: 'usage' }] }] }],
    ['interval', { ...CATALOG, products: [{ ...PRODUCT, prices: [{ ...PRICE, interval: 'quarter' }] }] }],
    ['currency exponent', { ...CATALOG, products: [{ ...PRODUCT, prices: [{ ...PRICE, exponent: 5 }] }] }],
    ['feature kind', { ...CATALOG, products: [{ ...PRODUCT, features: [{ ...FEATURE, kind: 'future' }] }] }],
  ])('rejects an unknown %s', (_name, value) => {
    expect(() => decodePricingCatalog(value)).toThrow('Invalid billing response.');
  });

  it('enforces the server product and feature caps', () => {
    expect(() => decodePricingCatalog({
      ...CATALOG,
      products: Array.from({ length: 51 }, () => PRODUCT),
    })).toThrow('Invalid billing response.');
    expect(() => decodePricingCatalog({
      ...CATALOG,
      products: [{
        ...PRODUCT,
        features: Array.from({ length: 31 }, () => FEATURE),
      }],
    })).toThrow('Invalid billing response.');
  });

  it.each([
    { status: 'redirect', url: 'https://checkout.example.test/pay', productId: 'pro', currency: 'USD', expiresAt: '2026-11-16T12:00:00.000Z' },
    { status: 'redirect', url: 'http://localhost:3000/pay', productId: 'pro', currency: 'USD', expiresAt: '2026-11-16T12:00:00.000Z' },
    { status: 'active', productId: 'pro' },
    { status: 'pending', retryAfterSeconds: 3 },
    { status: 'checkout_open', productId: 'pro', currency: 'EGP', expiresAt: '2026-11-16T12:00:00.000Z' },
    { status: 'already_subscribed', productId: 'starter' },
    { status: 'product_unavailable' },
    { status: 'checkout_unavailable' },
    { status: 'not_connected' },
    { status: 'no_organization' },
    { status: 'role_required' },
    { status: 'erased' },
  ])('decodes checkout status $status', (value) => {
    expect(decodeCheckoutResult({ ...value, ignored: 'drop' })).toEqual(value);
  });

  it.each([
    'javascript:alert(1)',
    'http://example.test/pay',
    '/relative',
  ])('rejects checkout redirect URL %s', (url) => {
    expect(() => decodeCheckoutResult({
      status: 'redirect',
      url,
      productId: 'pro',
      currency: 'USD',
      expiresAt: '2026-11-16T12:00:00.000Z',
    })).toThrow('Invalid billing response.');
  });

  it.each([
    { status: 'redirect', url: 'https://billing.example.test/s/token', expiresAt: '2026-11-16T12:00:00.000Z' },
    { status: 'not_connected' },
    { status: 'no_organization' },
    { status: 'role_required' },
    { status: 'no_customer' },
    { status: 'erased' },
  ])('decodes portal status $status', (value) => {
    expect(decodePortalResult({ ...value, ignored: 'drop' })).toEqual(value);
  });

  it('defaults entitlement commerce fields only when an older server omits them', () => {
    const base = {
      status: 'ok',
      subject: { type: 'user', id: 'user-1' },
      source: 'snapshot',
      fetchedAt: '2026-11-16T12:00:00.000Z',
      entitlements: [],
    };
    expect(decodeEntitlementList(base)).toMatchObject({
      subscription: null,
      canManage: false,
    });
    expect(decodeEntitlementList({
      ...base,
      subscription: {
        productId: 'pro',
        status: 'active',
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
      },
      canManage: true,
    })).toMatchObject({
      subscription: { productId: 'pro', status: 'active' },
      canManage: true,
    });
  });
});

describe('Pack wire decoders', () => {
  it('decodes the public Pack list allowlist and drops unknown fields at every level', () => {
    const value = decodePackList({
      ...PACK_LIST,
      environmentId: 'drop',
      packs: [{
        ...PACK,
        archivedAt: null,
        prices: [{ ...PACK_PRICE_EGP, providerPriceId: 'drop' }],
      }],
    });
    expect(value).toEqual({
      status: 'ok',
      environment: 'sandbox',
      packs: [{ ...PACK, prices: [PACK_PRICE_EGP] }],
    });
    expect(Object.keys(value)).toEqual(['status', 'environment', 'packs']);
    expect(Object.keys(value.packs[0]!)).toEqual([
      'sku', 'version', 'name', 'credits', 'listed', 'prices',
    ]);
    expect(Object.keys(value.packs[0]!.prices[0]!)).toEqual([
      'currency', 'exponent', 'total', 'net', 'tax', 'taxRateBps', 'taxBehavior',
    ]);
    expect(Object.isFrozen(value)).toBe(true);
    expect(Object.isFrozen(value.packs)).toBe(true);
    expect(Object.isFrozen(value.packs[0]!.prices[0])).toBe(true);
  });

  it('decodes an empty list for an environment without a billing connection', () => {
    expect(decodePackList({ status: 'not_connected', environment: 'live', packs: [] }))
      .toEqual({ status: 'not_connected', environment: 'live', packs: [] });
  });

  it('decodes the packs array of the server list on its own', () => {
    expect(decodePacks([{ ...PACK, listed: false, internal: 'drop' }]))
      .toEqual([{ ...PACK, listed: false }]);
  });

  it.each([
    ['list status', { ...PACK_LIST, status: 'paused' }],
    ['environment', { ...PACK_LIST, environment: 'preview' }],
    ['tax behavior', { ...PACK_LIST, packs: [{ ...PACK, prices: [{ ...PACK_PRICE_EGP, taxBehavior: 'reverse' }] }] }],
    ['currency', { ...PACK_LIST, packs: [{ ...PACK, prices: [{ ...PACK_PRICE_EGP, currency: 'egp' }] }] }],
    ['currency exponent', { ...PACK_LIST, packs: [{ ...PACK, prices: [{ ...PACK_PRICE_EGP, exponent: 5 }] }] }],
    ['zero total', { ...PACK_LIST, packs: [{ ...PACK, prices: [{ ...PACK_PRICE_EGP, total: 0 }] }] }],
    ['negative net', { ...PACK_LIST, packs: [{ ...PACK, prices: [{ ...PACK_PRICE_EGP, net: -1 }] }] }],
    ['fractional tax', { ...PACK_LIST, packs: [{ ...PACK, prices: [{ ...PACK_PRICE_EGP, tax: 1.5 }] }] }],
    ['tax rate above 100%', { ...PACK_LIST, packs: [{ ...PACK, prices: [{ ...PACK_PRICE_EGP, taxRateBps: 10_001 }] }] }],
    ['missing tax rate', { ...PACK_LIST, packs: [{ ...PACK, prices: [{ ...PACK_PRICE_EGP, taxRateBps: undefined }] }] }],
    ['sku', { ...PACK_LIST, packs: [{ ...PACK, sku: 'Growth' }] }],
    ['empty name', { ...PACK_LIST, packs: [{ ...PACK, name: '' }] }],
    ['version zero', { ...PACK_LIST, packs: [{ ...PACK, version: 0 }] }],
    ['credits zero', { ...PACK_LIST, packs: [{ ...PACK, credits: 0 }] }],
    ['listed flag', { ...PACK_LIST, packs: [{ ...PACK, listed: 'yes' }] }],
    ['prices', { ...PACK_LIST, packs: [{ ...PACK, prices: null }] }],
    ['packs', { ...PACK_LIST, packs: { growth: PACK } }],
  ])('rejects a Pack list with an invalid %s', (_name, value) => {
    expect(() => decodePackList(value)).toThrow('Invalid billing response.');
  });

  it('decodes a Pack purchase allowlist and drops unknown fields at every level', () => {
    const value = decodePackPurchase({
      ...PACK_PURCHASE,
      idempotencyKey: 'drop',
      pack: { ...PACK_PURCHASE.pack, listed: true },
      price: { ...PACK_PRICE_EGP, providerPriceId: 'drop' },
    });
    expect(value).toEqual(PACK_PURCHASE);
    expect(Object.keys(value)).toEqual([
      'id',
      'status',
      'failureCode',
      'environmentId',
      'environmentType',
      'organizationId',
      'userId',
      'pack',
      'price',
      'chargeId',
      'checkoutUrl',
      'returnUrl',
      'settledAt',
      'disputedAt',
      'checkedAt',
      'revision',
      'createdAt',
      'updatedAt',
    ]);
    expect(Object.keys(value.pack)).toEqual(['sku', 'version', 'name', 'credits']);
    expect(Object.isFrozen(value)).toBe(true);
    expect(Object.isFrozen(value.pack)).toBe(true);
    expect(Object.isFrozen(value.price)).toBe(true);
  });

  it.each([
    ['creating', { status: 'creating', chargeId: null, checkoutUrl: null, checkedAt: null, revision: 0 }],
    ['open on a loopback page', { checkoutUrl: 'http://localhost:4000/pay/1', returnUrl: 'http://127.0.0.1:3000/wallet' }],
    ['succeeded', { status: 'succeeded', checkoutUrl: null, settledAt: '2026-12-04T09:05:00.000Z', revision: 2 }],
    ['succeeded and disputed', { status: 'succeeded', checkoutUrl: null, settledAt: '2026-12-04T09:05:00.000Z', disputedAt: '2026-12-09T09:05:00.000Z' }],
    ['failed payment', { status: 'failed', failureCode: 'payment_failed', checkoutUrl: null }],
    ['terms mismatch', { status: 'failed', failureCode: 'terms_mismatch', checkoutUrl: null }],
    ['refused checkout', { status: 'failed', failureCode: 'checkout_refused', chargeId: null, checkoutUrl: null }],
    ['erased customer', { status: 'failed', failureCode: 'customer_erased', chargeId: null, checkoutUrl: null }],
    ['failed for a newer reason', { status: 'failed', failureCode: 'card_expired', checkoutUrl: null }],
    ['user billed', { organizationId: null }],
    ['deleted acting user', { userId: null }],
    ['production', { environmentType: 'production' }],
  ])('decodes a purchase that is %s', (_name, overrides) => {
    const value = { ...PACK_PURCHASE, ...overrides };
    expect(decodePackPurchase(value)).toEqual(value);
  });

  it.each([
    ['status', { status: 'refunded' }],
    ['failure code', { failureCode: 'Not a code' }],
    ['environment type', { environmentType: 'staging' }],
    ['tax behavior', { price: { ...PACK_PRICE_EGP, taxBehavior: 'reverse' } }],
    ['id', { id: 'purchase-1' }],
    ['environment id', { environmentId: 'env-1' }],
    ['organization id', { organizationId: 'org-1' }],
    ['user id', { userId: 42 }],
    ['pack', { pack: null }],
    ['pack version', { pack: { ...PACK_PURCHASE.pack, version: 0 } }],
    ['pack credits', { pack: { ...PACK_PURCHASE.pack, credits: 1.5 } }],
    ['price', { price: [PACK_PRICE_EGP] }],
    ['charge id', { chargeId: 7 }],
    ['script checkout URL', { checkoutUrl: 'javascript:alert(1)' }],
    ['insecure checkout URL', { checkoutUrl: 'http://pay.example.test/c/fixture' }],
    ['return URL', { returnUrl: null }],
    ['settled time', { settledAt: 1_764_839_100 }],
    ['revision', { revision: -1 }],
    ['missing created time', { createdAt: undefined }],
  ])('rejects a Pack purchase with an invalid %s', (_name, overrides) => {
    expect(() => decodePackPurchase({ ...PACK_PURCHASE, ...overrides }))
      .toThrow('Invalid billing response.');
  });

  it('fails only the response that carries an unknown status', () => {
    expect(() => decodePackPurchase({ ...PACK_PURCHASE, status: 'refunded' })).toThrow(TypeError);
    expect(decodePackPurchase(PACK_PURCHASE)).toEqual(PACK_PURCHASE);
    expect(() => decodePackList({
      ...PACK_LIST,
      packs: [{ ...PACK, prices: [{ ...PACK_PRICE_EGP, taxBehavior: 'reverse' }] }],
    })).toThrow(TypeError);
    expect(decodePackList(PACK_LIST)).toEqual(PACK_LIST);
  });

  it('keeps Packs out of the pricing catalog', () => {
    const value = decodePricingCatalog({ ...CATALOG, packs: [PACK] });
    expect(value).toEqual(CATALOG);
    expect(value).not.toHaveProperty('packs');
    expect(() => decodePricingCatalog({
      ...CATALOG,
      products: [{ ...PRODUCT, prices: [{ ...PRICE, kind: 'one_time' }] }],
    })).toThrow('Invalid billing response.');
  });
});
