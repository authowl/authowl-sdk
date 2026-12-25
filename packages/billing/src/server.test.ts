import {
  AuthorizationError,
  isAuthorizationError,
} from '@authowl/core/server';
import { AuthServiceError, auth } from '@authowl/next/server';
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  BillingUnavailableError,
  FeatureDeniedError,
  PackPurchaseError,
  checkFeature,
  createPackPurchase,
  getPackPurchase,
  hasFeature,
  listPacks,
  requireFeature,
  type FeatureCheckOptions,
} from './server';
import {
  ORG_ID,
  PACK,
  PACK_EGP_ONLY,
  PACK_PURCHASE,
  PURCHASE_ID,
  USER_ID,
} from './test-fixtures';

vi.mock('@authowl/next/server', async (importOriginal) => ({
  // eslint-disable-next-line @typescript-eslint/consistent-type-imports -- The mock preserves runtime exports.
  ...((await importOriginal()) as typeof import('@authowl/next/server')),
  auth: vi.fn(),
}));

const PROJECT_ID = '00000000-0000-4000-8000-000000000001';
const SECRET_KEY = ['sk_test', PROJECT_ID, 'billingserverfixture'].join('_');
const API_URL = 'https://auth.example.test';
const BILLING_URL = `${API_URL}/api/v1/billing/check`;
const authMock = vi.mocked(auth);

const allowed = {
  feature: 'reports',
  allowed: true,
  kind: 'boolean',
  balance: null,
  reason: null,
  source: 'live',
  subject: { type: 'user', id: USER_ID },
} as const;

function options(fetch: typeof globalThis.fetch) {
  return { secretKey: SECRET_KEY, apiUrl: API_URL, fetch };
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

function replying(make: () => Response) {
  return vi.fn<typeof globalThis.fetch>(async () => make());
}

function sentBody(fetch: ReturnType<typeof replying>): unknown {
  return JSON.parse(String(fetch.mock.calls[0]?.[1]?.body));
}

function problem(
  status: number,
  code: string,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify({
    type: 'https://auth.example.test/problems/request',
    title: 'Request rejected',
    status,
    detail: 'The request was rejected.',
    instance: 'urn:authowl:request:billing-fixture',
    code,
  }), {
    status,
    headers: { 'content-type': 'application/problem+json', ...headers },
  });
}

function signedIn(organizationId: string | null = ORG_ID) {
  authMock.mockResolvedValue({
    user: { id: USER_ID, email: 'billing@example.test' },
    session: {
      id: '00000000-0000-4000-8000-000000000004',
      expiresAt: '2026-11-15T00:00:00.000Z',
      activeOrganizationId: organizationId,
    },
  });
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('checkFeature', () => {
  it('sends one Admin API request and removes the subject from the result', async () => {
    const fetch = replying(() => json(allowed));
    await expect(checkFeature({ feature: 'reports', userId: USER_ID }, options(fetch)))
      .resolves.toEqual({
        feature: 'reports',
        allowed: true,
        kind: 'boolean',
        balance: null,
        reason: null,
        source: 'live',
      });

    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(BILLING_URL);
    expect(init?.method).toBe('POST');
    expect(init?.cache).toBe('no-store');
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${SECRET_KEY}`);
    expect(new Headers(init?.headers).get('content-type')).toBe('application/json');
    expect(sentBody(fetch)).toEqual({ feature: 'reports', userId: USER_ID });
  });

  it('includes organizationId only when it is defined', async () => {
    const fetch = replying(() => json(allowed));
    await checkFeature(
      { feature: 'reports', userId: USER_ID, organizationId: ORG_ID },
      options(fetch),
    );
    expect(sentBody(fetch)).toEqual({
      feature: 'reports',
      userId: USER_ID,
      organizationId: ORG_ID,
    });
  });

  it('uses the environment fallbacks', async () => {
    vi.stubEnv('AUTHOWL_SECRET_KEY', SECRET_KEY);
    vi.stubEnv('AUTHOWL_API_URL', API_URL);
    const fetch = replying(() => json(allowed));
    await checkFeature({ feature: 'reports', userId: USER_ID }, { fetch });
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0]?.[0]).toBe(BILLING_URL);
    expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get('authorization'))
      .toBe(`Bearer ${SECRET_KEY}`);
  });

  it.each([undefined, null, 42, ['reports']])(
    'rejects a non-string feature before transport: %j',
    async (feature) => {
      const fetch = vi.fn<typeof globalThis.fetch>();
      await expect(checkFeature({ feature: feature as never }, options(fetch)))
        .rejects.toBeInstanceOf(TypeError);
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it.each(['', 'Reports', `${'a'.repeat(129)}`, 'reports\n'])(
    'rejects an invalid feature before configuration: %j',
    async (feature) => {
      const fetch = vi.fn<typeof globalThis.fetch>();
      await expect(checkFeature({ feature }, { fetch }))
        .rejects.toBeInstanceOf(TypeError);
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it('accepts a 128 character feature', async () => {
    const fetch = replying(() => json({ ...allowed, feature: 'a'.repeat(128) }));
    await expect(checkFeature({ feature: 'a'.repeat(128) }, options(fetch)))
      .resolves.toMatchObject({ feature: 'a'.repeat(128) });
  });

  it('rejects a bad feature before configuration or transport work', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    await expect(checkFeature({ feature: 'Reports!' }, { fetch }))
      .rejects.toThrow(TypeError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('requires a secret key without making a request', async () => {
    vi.stubEnv('AUTHOWL_SECRET_KEY', '');
    const fetch = vi.fn<typeof globalThis.fetch>();
    const error = await checkFeature(
      { feature: 'reports' },
      { apiUrl: API_URL, fetch },
    ).catch((value) => value);
    expect(error).toBeInstanceOf(TypeError);
    expect(error.message).toContain('billing:read');
    expect(error.message).not.toContain(SECRET_KEY);
    expect(error.cause).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('never replaces an explicit empty secret key with the environment key', async () => {
    vi.stubEnv('AUTHOWL_SECRET_KEY', SECRET_KEY);
    const fetch = vi.fn<typeof globalThis.fetch>();
    const error = await checkFeature(
      { feature: 'reports' },
      { secretKey: '', apiUrl: API_URL, fetch },
    ).catch((value) => value);
    expect(error).toBeInstanceOf(TypeError);
    expect(error.message).toContain('billing:read');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps direct organization-required responses as TypeError', async () => {
    const fetch = replying(() => problem(400, 'INVALID_REQUEST'));
    await expect(checkFeature(
      { feature: 'reports', userId: USER_ID },
      options(fetch),
    )).rejects.toBeInstanceOf(TypeError);
  });

  it.each([
    [401, 'INVALID_SECRET_KEY'],
    [401, 'SECRET_KEY_REQUIRED'],
  ])('maps %s %s to a scoped configuration error', async (status, code) => {
    const fetch = replying(() => problem(status, code));
    const error = await checkFeature({ feature: 'reports' }, options(fetch)).catch((value) => value);
    expect(error).toBeInstanceOf(TypeError);
    expect(error.message).toContain(code);
    expect(error.message).toContain('billing:read');
    expect(error.message).not.toContain(SECRET_KEY);
  });

  it('maps insufficient scope to key replacement guidance', async () => {
    const fetch = replying(() => problem(403, 'INSUFFICIENT_SCOPE'));
    const error = await checkFeature({ feature: 'reports' }, options(fetch))
      .catch((value) => value);
    expect(error).toBeInstanceOf(TypeError);
    expect(error.message).toContain('billing:read');
    expect(error.message).toContain('create a new secret key');
    expect(error.message).not.toContain(SECRET_KEY);
  });

  it('maps a non-scope 403 to a TypeError naming its code', async () => {
    const fetch = replying(() => problem(403, 'FORBIDDEN'));
    const error = await checkFeature({ feature: 'reports' }, options(fetch))
      .catch((value) => value);
    expect(error).toBeInstanceOf(TypeError);
    expect(error.message).toContain('FORBIDDEN');
    expect(error.message).not.toContain('create a new secret key');
  });

  it('maps other bad requests to a TypeError naming the code', async () => {
    const fetch = replying(() => problem(400, 'INVALID_REQUEST'));
    await expect(checkFeature({ feature: 'reports' }, options(fetch)))
      .rejects.toThrow('INVALID_REQUEST');
  });

  it.each([503, 429, 404, 500])('maps status %s to billing unavailable', async (status) => {
    const fetch = replying(() => problem(status, 'BILLING_UNAVAILABLE'));
    await expect(checkFeature({ feature: 'reports' }, options(fetch)))
      .rejects.toBeInstanceOf(BillingUnavailableError);
  });

  it('keeps the fixed unavailable error contract and its cause', async () => {
    const fetch = replying(() => problem(503, 'BILLING_UNAVAILABLE'));
    const error = await checkFeature({ feature: 'reports' }, options(fetch))
      .catch((value) => value);
    expect(error).toBeInstanceOf(BillingUnavailableError);
    expect(error).toMatchObject({
      name: 'BillingUnavailableError',
      message: 'Billing is unavailable. No feature was granted.',
    });
    expect(error.cause).toMatchObject({ status: 503, code: 'BILLING_UNAVAILABLE' });
  });

  it('maps a network failure to billing unavailable', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      throw new Error('offline');
    });
    await expect(checkFeature({ feature: 'reports' }, options(fetch)))
      .rejects.toBeInstanceOf(BillingUnavailableError);
  });

  it('maps a 200 body that fails the response schema to billing unavailable', async () => {
    const fetch = replying(() => json({ feature: 1 }));
    await expect(checkFeature({ feature: 'reports' }, options(fetch)))
      .rejects.toBeInstanceOf(BillingUnavailableError);
  });

  it('times out even when the custom fetch ignores its abort signal', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn<typeof globalThis.fetch>(() => new Promise(() => {}));
    const assertion = expect(checkFeature({ feature: 'reports' }, options(fetch)))
      .rejects.toBeInstanceOf(BillingUnavailableError);
    await vi.advanceTimersByTimeAsync(10_000);
    await assertion;
  });
});

describe('hasFeature', () => {
  it('returns false without a session and makes no request', async () => {
    authMock.mockResolvedValue(null);
    const fetch = vi.fn<typeof globalThis.fetch>();
    await expect(hasFeature({ feature: 'reports' }, options(fetch))).resolves.toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('returns false for an AuthServiceError and makes no request', async () => {
    authMock.mockRejectedValue(new AuthServiceError('session unavailable'));
    const fetch = vi.fn<typeof globalThis.fetch>();
    await expect(hasFeature({ feature: 'reports' }, options(fetch))).resolves.toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('propagates an auth configuration error without making a request', async () => {
    const configuration = new Error('AuthOwl is not configured');
    authMock.mockRejectedValue(configuration);
    const fetch = vi.fn<typeof globalThis.fetch>();
    await expect(hasFeature({ feature: 'reports' }, options(fetch)))
      .rejects.toBe(configuration);
    await expect(requireFeature({ feature: 'reports' }, options(fetch)))
      .rejects.toBe(configuration);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    [true, true],
    [false, false],
  ])('returns %s when allowed is %s', async (expected, decision) => {
    signedIn();
    const fetch = replying(() => json({
      ...allowed,
      allowed: decision,
      reason: decision ? null : 'not_granted',
    }));
    await expect(hasFeature({ feature: 'reports' }, options(fetch))).resolves.toBe(expected);
    expect(sentBody(fetch)).toEqual({
      feature: 'reports', userId: USER_ID, organizationId: ORG_ID,
    });
  });

  it('omits a null organization and maps organization-required to false', async () => {
    signedIn(null);
    const fetch = replying(() => problem(400, 'INVALID_REQUEST'));
    await expect(hasFeature({ feature: 'reports' }, options(fetch))).resolves.toBe(false);
    expect(sentBody(fetch)).toEqual({
      feature: 'reports', userId: USER_ID,
    });
  });

  it.each([
    [ORG_ID, 'INVALID_REQUEST'],
    [null, 'VALIDATION_FAILED'],
  ] as const)('does not map a 400 for organization %s and code %s', async (organizationId, code) => {
    signedIn(organizationId);
    const hasFetch = replying(() => problem(400, code));
    await expect(hasFeature({ feature: 'reports' }, options(hasFetch)))
      .rejects.toBeInstanceOf(TypeError);

    signedIn(organizationId);
    const requireFetch = replying(() => problem(400, code));
    await expect(requireFeature({ feature: 'reports' }, options(requireFetch)))
      .rejects.toBeInstanceOf(TypeError);
  });

  it('validates a helper feature before reading the session', async () => {
    authMock.mockResolvedValue(null);
    const fetch = vi.fn<typeof globalThis.fetch>();
    await expect(hasFeature({ feature: undefined as never }, options(fetch)))
      .rejects.toBeInstanceOf(TypeError);
    await expect(requireFeature({ feature: undefined as never }, options(fetch)))
      .rejects.toBeInstanceOf(TypeError);
    expect(authMock).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('fails closed on an outage but propagates configuration errors', async () => {
    signedIn();
    const outage = replying(() => problem(503, 'BILLING_UNAVAILABLE'));
    await expect(hasFeature({ feature: 'reports' }, options(outage))).resolves.toBe(false);
    const badKey = replying(() => problem(401, 'INVALID_SECRET_KEY'));
    await expect(hasFeature({ feature: 'reports' }, options(badKey))).rejects.toThrow(TypeError);
  });
});

describe('requireFeature', () => {
  it('throws the standard unauthenticated authorization error', async () => {
    authMock.mockResolvedValue(null);
    const error = await requireFeature({ feature: 'reports' }, options(vi.fn()))
      .catch((value) => value);
    expect(error).toBeInstanceOf(AuthorizationError);
    expect(error).toMatchObject({ status: 401, reason: 'unauthenticated' });
  });

  it.each([
    ['no_customer', 'no_customer'],
    ['not_granted', 'not_granted'],
    ['spend_limit', 'spend_limit'],
  ] as const)('preserves the %s denial', async (reason, denial) => {
    signedIn();
    const fetch = replying(() => json({
      ...allowed, allowed: false, reason,
    }));
    const error = await requireFeature({ feature: 'reports' }, options(fetch))
      .catch((value) => value);
    expect(error).toBeInstanceOf(FeatureDeniedError);
    expect(error).toBeInstanceOf(AuthorizationError);
    expect(error).toMatchObject({
      status: 403,
      reason: 'forbidden',
      feature: 'reports',
      denial,
      name: 'AuthorizationError',
    });
    expect(isAuthorizationError(error)).toBe(true);
  });

  it('allowed decides, whatever reason and source this version does not know', async () => {
    signedIn();
    const newer = { ...allowed, reason: 'trial', source: 'cache' };
    const fetch = replying(() => json(newer));
    await expect(requireFeature({ feature: 'reports' }, options(fetch))).resolves.toMatchObject({ allowed: true, reason: 'trial', source: 'cache' });
  });

  it.each([
    ['decision', { allowed: 'no' }],
    ['reason', { allowed: false, reason: 'Not a reason' }],
    ['source', { source: 7 }],
  ])('an answer with a wrong %s stays an outage', async (_name, change) => {
    signedIn();
    const fetch = replying(() => json({ ...allowed, ...change }));
    await expect(requireFeature({ feature: 'reports' }, options(fetch))).rejects.toBeInstanceOf(BillingUnavailableError);
  });

  it('maps an organization-required response to no_organization', async () => {
    signedIn(null);
    const fetch = replying(() => problem(400, 'INVALID_REQUEST'));
    await expect(requireFeature({ feature: 'reports' }, options(fetch)))
      .rejects.toMatchObject({ denial: 'no_organization', status: 403 });
  });

  it('returns an allowed check', async () => {
    signedIn();
    const fetch = replying(() => json(allowed));
    await expect(requireFeature({ feature: 'reports' }, options(fetch)))
      .resolves.toMatchObject({ allowed: true, feature: 'reports' });
  });

  it('rethrows an outage, insufficient scope, and AuthServiceError', async () => {
    signedIn();
    const outage = replying(() => problem(503, 'BILLING_UNAVAILABLE'));
    await expect(requireFeature({ feature: 'reports' }, options(outage)))
      .rejects.toBeInstanceOf(BillingUnavailableError);

    signedIn();
    const scope = replying(() => problem(403, 'INSUFFICIENT_SCOPE'));
    await expect(requireFeature({ feature: 'reports' }, options(scope)))
      .rejects.toBeInstanceOf(TypeError);

    const serviceError = new AuthServiceError('session unavailable');
    authMock.mockRejectedValue(serviceError);
    await expect(requireFeature({ feature: 'reports' }, options(vi.fn())))
      .rejects.toBe(serviceError);
  });
});

describe('BillingUnavailableError', () => {
  it('keeps its one-argument form and reports no retry delay', () => {
    const cause = new Error('offline');
    const error = new BillingUnavailableError(cause);
    expect(error).toMatchObject({
      name: 'BillingUnavailableError',
      message: 'Billing is unavailable. No feature was granted.',
      retryAfterSeconds: null,
    });
    expect(error.cause).toBe(cause);
  });

  it('takes a retry delay and a message as options', () => {
    const cause = new Error('offline');
    expect(new BillingUnavailableError(cause, { retryAfterSeconds: 5 })).toMatchObject({
      message: 'Billing is unavailable. No feature was granted.',
      retryAfterSeconds: 5,
      cause,
    });
    expect(new BillingUnavailableError(cause, { message: 'Try later.' })).toMatchObject({
      message: 'Try later.',
      retryAfterSeconds: null,
      cause,
    });
  });

  it.each([
    [429, 'RATE_LIMITED', '17', 17],
    [503, 'BILLING_UNAVAILABLE', '3', 3],
    [500, 'INTERNAL_ERROR', undefined, null],
  ])('carries the retry delay of a %s %s feature check', async (status, code, header, expected) => {
    const fetch = replying(() => problem(
      status,
      code,
      header === undefined ? {} : { 'retry-after': header },
    ));
    const error = await checkFeature({ feature: 'reports' }, options(fetch))
      .catch((value) => value);
    expect(error).toBeInstanceOf(BillingUnavailableError);
    expect(error.retryAfterSeconds).toBe(expected);
  });

  it('reports no retry delay for a network failure', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      throw new Error('offline');
    });
    const error = await checkFeature({ feature: 'reports' }, options(fetch))
      .catch((value) => value);
    expect(error).toBeInstanceOf(BillingUnavailableError);
    expect(error.retryAfterSeconds).toBeNull();
  });
});

const PACKS_URL = `${API_URL}/api/v1/billing/packs`;
const PURCHASES_URL = `${API_URL}/api/v1/billing/pack-purchases`;
const SERVER_PACK_LIST = {
  environmentId: PROJECT_ID,
  environmentType: 'development',
  packs: [PACK_EGP_ONLY, { ...PACK, listed: false }],
};
const PURCHASE_INPUT = {
  organizationId: ORG_ID,
  userId: USER_ID,
  sku: 'growth',
  version: 3,
  currency: 'EGP',
  returnUrl: 'https://app.example.test/wallet/top-ups/123',
  idempotencyKey: 'top-up-123',
} as const;
const PACK_UNAVAILABLE = 'Billing is unavailable. Retry the Pack request.';
const PURCHASE_UNAVAILABLE =
  'Billing is unavailable. Retry the Pack purchase with the same idempotency key.';

describe.each([
  {
    name: 'listPacks',
    scope: 'billing:read',
    otherScope: 'billing:write',
    unavailable: PACK_UNAVAILABLE,
    call: (callOptions: FeatureCheckOptions) => listPacks({}, callOptions),
  },
  {
    name: 'getPackPurchase',
    scope: 'billing:read',
    otherScope: 'billing:write',
    unavailable: PACK_UNAVAILABLE,
    call: (callOptions: FeatureCheckOptions) => getPackPurchase(PURCHASE_ID, callOptions),
  },
  {
    name: 'createPackPurchase',
    scope: 'billing:write',
    otherScope: 'billing:read',
    unavailable: PURCHASE_UNAVAILABLE,
    call: (callOptions: FeatureCheckOptions) => createPackPurchase(PURCHASE_INPUT, callOptions),
  },
])('$name when the Admin API refuses or fails', ({ name, scope, otherScope, unavailable, call }) => {
  it('requires a secret key without making a request', async () => {
    vi.stubEnv('AUTHOWL_SECRET_KEY', '');
    const fetch = vi.fn<typeof globalThis.fetch>();
    const error = await call({ apiUrl: API_URL, fetch }).catch((value) => value);
    expect(error).toBeInstanceOf(TypeError);
    expect(error.message).toContain(name);
    expect(error.message).toContain(scope);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    [400, 'INVALID_REQUEST', 'INVALID_REQUEST'],
    [401, 'INVALID_SECRET_KEY', scope],
    [401, 'SECRET_KEY_REQUIRED', scope],
    [403, 'INSUFFICIENT_SCOPE', `create a new secret key with ${scope}`],
    [403, 'PLAN_REQUIRED', 'PLAN_REQUIRED'],
  ])('maps %s %s to a TypeError', async (status, code, text) => {
    const fetch = replying(() => problem(status, code));
    const error = await call(options(fetch)).catch((value) => value);
    expect(error).toBeInstanceOf(TypeError);
    expect(error.message).toContain(text);
    expect(error.message).not.toContain(otherScope);
    expect(error.message).not.toContain(SECRET_KEY);
    expect(error.cause).toMatchObject({ status, code });
  });

  it.each([
    [429, 'RATE_LIMITED', '17', 17],
    [503, 'BILLING_UNAVAILABLE', '3', 3],
    [500, 'INTERNAL_ERROR', undefined, null],
    [502, 'UNKNOWN_ERROR', undefined, null],
    [404, 'UNKNOWN_ERROR', undefined, null],
  ])('maps %s %s to billing unavailable with its retry delay', async (status, code, header, expected) => {
    const fetch = replying(() => problem(
      status,
      code,
      header === undefined ? {} : { 'retry-after': header },
    ));
    const error = await call(options(fetch)).catch((value) => value);
    expect(error).toBeInstanceOf(BillingUnavailableError);
    expect(error).toMatchObject({ message: unavailable, retryAfterSeconds: expected });
    expect(error.cause).toMatchObject({ status, code });
  });

  it('maps a network failure to billing unavailable with no retry delay', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      throw new Error('offline');
    });
    const error = await call(options(fetch)).catch((value) => value);
    expect(error).toBeInstanceOf(BillingUnavailableError);
    expect(error).toMatchObject({ message: unavailable, retryAfterSeconds: null });
    expect(error.cause).toMatchObject({ name: 'AuthOwlAdminNetworkError', kind: 'network' });
  });
});

// The Admin client accepts each of these answers. Only this package's decoder refuses them.
describe.each([
  {
    name: 'listPacks',
    unavailable: PACK_UNAVAILABLE,
    body: { ...SERVER_PACK_LIST, packs: Array.from({ length: 1_001 }, () => PACK) },
    call: (callOptions: FeatureCheckOptions) => listPacks({}, callOptions),
  },
  {
    name: 'getPackPurchase',
    unavailable: PACK_UNAVAILABLE,
    body: { ...PACK_PURCHASE, checkoutUrl: 'http://pay.example.test/x' },
    call: (callOptions: FeatureCheckOptions) => getPackPurchase(PURCHASE_ID, callOptions),
  },
  {
    name: 'createPackPurchase',
    unavailable: PURCHASE_UNAVAILABLE,
    body: { ...PACK_PURCHASE, checkoutUrl: 'http://pay.example.test/x' },
    call: (callOptions: FeatureCheckOptions) => createPackPurchase(PURCHASE_INPUT, callOptions),
  },
])('$name with an answer only its decoder refuses', ({ unavailable, body, call }) => {
  it('reports billing unavailable with the decoder error as its cause', async () => {
    const fetch = replying(() => json(body));
    const error = await call(options(fetch)).catch((value) => value);
    expect(error).toBeInstanceOf(BillingUnavailableError);
    expect(error).toMatchObject({ message: unavailable, retryAfterSeconds: null });
    expect(error.cause).toBeInstanceOf(TypeError);
    expect(error.cause).toMatchObject({ message: 'Invalid billing response.' });
    expect(fetch).toHaveBeenCalledOnce();
  });
});

describe('listPacks', () => {
  it('reads the server list with no query and returns only its Packs', async () => {
    const fetch = replying(() => json(SERVER_PACK_LIST));
    const packs = await listPacks({}, options(fetch));
    expect(packs).toEqual(SERVER_PACK_LIST.packs);
    expect(Object.isFrozen(packs)).toBe(true);
    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe(PACKS_URL);
    expect(init?.method).toBe('GET');
    expect(init?.cache).toBe('no-store');
    expect(init?.body).toBeUndefined();
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${SECRET_KEY}`);
  });

  it.each([
    [{ currency: 'EGP' }, '?currency=EGP'],
    [{ includeUnlisted: true }, '?includeUnlisted=true'],
    [{ currency: 'USD', includeUnlisted: true }, '?currency=USD&includeUnlisted=true'],
    [{ includeUnlisted: false }, ''],
    [{ currency: undefined, includeUnlisted: undefined }, ''],
  ])('sends %j as the query %j', async (input, query) => {
    const fetch = replying(() => json(SERVER_PACK_LIST));
    await listPacks(input, options(fetch));
    expect(String(fetch.mock.calls[0]?.[0])).toBe(`${PACKS_URL}${query}`);
  });

  it('uses the environment fallbacks when called with no argument', async () => {
    vi.stubEnv('AUTHOWL_SECRET_KEY', SECRET_KEY);
    vi.stubEnv('AUTHOWL_API_URL', API_URL);
    vi.stubGlobal('fetch', replying(() => json(SERVER_PACK_LIST)));
    try {
      await expect(listPacks()).resolves.toHaveLength(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('answers without a field that a newer server added', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(json({ ...SERVER_PACK_LIST, packs: SERVER_PACK_LIST.packs.map((pack) => ({ ...pack, archivedAt: null })) }))
      .mockResolvedValueOnce(json(SERVER_PACK_LIST));
    expect(await listPacks({}, options(fetch))).toEqual(await listPacks({}, options(fetch)));
  });

  it.each([
    ['an unknown tax behavior', { ...SERVER_PACK_LIST, packs: [{ ...PACK, prices: [{ ...PACK.prices[0], taxBehavior: 'reverse' }] }] }],
    ['no packs', { environmentId: PROJECT_ID, environmentType: 'development' }],
  ])('fails only the response with %s', async (_name, body) => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(json(body))
      .mockResolvedValueOnce(json(SERVER_PACK_LIST));
    await expect(listPacks({}, options(fetch))).rejects.toBeInstanceOf(BillingUnavailableError);
    await expect(listPacks({}, options(fetch))).resolves.toHaveLength(2);
  });
});

describe('createPackPurchase', () => {
  it.each([201, 200])('sends the idempotency key as a header and exactly the purchase body: %s', async (status) => {
    const fetch = replying(() => json(PACK_PURCHASE, status));
    const purchase = await createPackPurchase(PURCHASE_INPUT, options(fetch));
    expect(purchase).toEqual(PACK_PURCHASE);
    expect(Object.isFrozen(purchase)).toBe(true);

    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe(PURCHASES_URL);
    expect(init?.method).toBe('POST');
    expect(init?.cache).toBe('no-store');
    const headers = new Headers(init?.headers);
    expect(headers.get('idempotency-key')).toBe('top-up-123');
    expect(headers.get('authorization')).toBe(`Bearer ${SECRET_KEY}`);
    expect(headers.get('content-type')).toBe('application/json');
    expect(sentBody(fetch)).toEqual({
      organizationId: ORG_ID,
      userId: USER_ID,
      sku: 'growth',
      version: 3,
      currency: 'EGP',
      returnUrl: 'https://app.example.test/wallet/top-ups/123',
    });
  });

  it('omits organizationId in a user-billed environment', async () => {
    const fetch = replying(() => json({ ...PACK_PURCHASE, organizationId: null }, 201));
    const { organizationId: _organizationId, ...input } = PURCHASE_INPUT;
    await createPackPurchase(input, options(fetch));
    expect(sentBody(fetch)).toEqual({
      userId: USER_ID,
      sku: 'growth',
      version: 3,
      currency: 'EGP',
      returnUrl: 'https://app.example.test/wallet/top-ups/123',
    });
  });

  it('never forwards a field the caller smuggled into the input', async () => {
    const fetch = replying(() => json(PACK_PURCHASE, 201));
    await createPackPurchase(
      { ...PURCHASE_INPUT, amount: 1, tax: 0, credits: 999_999 } as typeof PURCHASE_INPUT,
      options(fetch),
    );
    expect(Object.keys(sentBody(fetch) as object).sort()).toEqual([
      'currency', 'organizationId', 'returnUrl', 'sku', 'userId', 'version',
    ]);
  });

  it('returns a purchase the payment layer refused instead of throwing', async () => {
    const refused = {
      ...PACK_PURCHASE,
      status: 'failed',
      failureCode: 'checkout_refused',
      chargeId: null,
      checkoutUrl: null,
    };
    const fetch = replying(() => json(refused, 201));
    await expect(createPackPurchase(PURCHASE_INPUT, options(fetch))).resolves.toEqual(refused);
  });

  it.each([
    ['empty', ''],
    ['256 characters', 'k'.repeat(256)],
    ['a space', 'top up 123'],
    ['a line break', 'top-up\n123'],
    ['a non-ASCII character', 'top-up-١'],
    ['not a string', 123],
    ['null', null],
    ['missing', undefined],
  ])('rejects an idempotency key that is %s before any request', async (_name, idempotencyKey) => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    await expect(createPackPurchase(
      { ...PURCHASE_INPUT, idempotencyKey: idempotencyKey as string },
      options(fetch),
    )).rejects.toThrow(TypeError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['k', 'k'.repeat(255), '!~:top-up/123'])('accepts the idempotency key %j', async (idempotencyKey) => {
    const fetch = replying(() => json(PACK_PURCHASE, 201));
    await createPackPurchase({ ...PURCHASE_INPUT, idempotencyKey }, options(fetch));
    expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get('idempotency-key'))
      .toBe(idempotencyKey);
  });

  it.each([
    [404, 'PACK_NOT_FOUND'],
    [404, 'NOT_FOUND'],
    [409, 'PACK_VERSION_STALE'],
    [409, 'PACK_ARCHIVED'],
    [409, 'PACK_CURRENCY_UNAVAILABLE'],
    [409, 'IDEMPOTENCY_KEY_REUSED'],
    [409, 'PURCHASE_IN_PROGRESS'],
    [409, 'BILLING_NOT_CONNECTED'],
    [409, 'BILLING_CUSTOMER_ERASED'],
    [403, 'BILLING_PERMISSION_REQUIRED'],
  ] as const)('maps %s %s to a PackPurchaseError', async (status, code) => {
    const fetch = replying(() => problem(status, code, { 'x-request-id': 'req-pack-1' }));
    const error = await createPackPurchase(PURCHASE_INPUT, options(fetch))
      .catch((value) => value);
    expect(error).toBeInstanceOf(PackPurchaseError);
    expect(error).not.toBeInstanceOf(TypeError);
    expect(error).toMatchObject({
      name: 'PackPurchaseError',
      code,
      status,
      retryAfterSeconds: null,
      requestId: 'req-pack-1',
    });
    expect(error.message).toContain(code);
    expect(error.message).not.toContain(SECRET_KEY);
    expect(error.cause).toMatchObject({ status, code });
  });

  // The Admin client owns the Retry-After rule. These rows prove this error carries its answer.
  it.each([
    ['2', 2],
    ['0', 1],
    ['999999', 86_400],
    ['Fri, 04 Dec 2026 09:00:00 GMT', null],
    [undefined, null],
  ])('carries the retry delay %j of a purchase still being opened as %j', async (header, expected) => {
    const fetch = replying(() => problem(
      409,
      'PURCHASE_IN_PROGRESS',
      header === undefined ? {} : { 'retry-after': header },
    ));
    const error = await createPackPurchase(PURCHASE_INPUT, options(fetch))
      .catch((value) => value);
    expect(error).toBeInstanceOf(PackPurchaseError);
    expect(error).toMatchObject({
      code: 'PURCHASE_IN_PROGRESS',
      status: 409,
      retryAfterSeconds: expected,
      requestId: null,
    });
  });

  // A status that says outage wins over a code that says refusal.
  it.each([
    [503, 'PURCHASE_IN_PROGRESS', '4', 4],
    [429, 'PACK_NOT_FOUND', undefined, null],
  ])('maps %s %s to billing unavailable, not to a refusal', async (status, code, header, expected) => {
    const fetch = replying(() => problem(
      status,
      code,
      header === undefined ? {} : { 'retry-after': header },
    ));
    const error = await createPackPurchase(PURCHASE_INPUT, options(fetch))
      .catch((value) => value);
    expect(error).toBeInstanceOf(BillingUnavailableError);
    expect(error).toMatchObject({ message: PURCHASE_UNAVAILABLE, retryAfterSeconds: expected });
    expect(error.cause).toMatchObject({ status, code });
  });

  it('rethrows a conflict it does not know', async () => {
    const fetch = replying(() => problem(409, 'VERSION_CONFLICT'));
    await expect(createPackPurchase(PURCHASE_INPUT, options(fetch))).rejects.toMatchObject({
      name: 'AuthOwlAdminApiError',
      status: 409,
      code: 'VERSION_CONFLICT',
    });
  });

  it('treats a response it cannot decode as unavailable, so the same key is retried', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(json({ ...PACK_PURCHASE, status: 'refunded' }, 201))
      .mockResolvedValueOnce(json(PACK_PURCHASE, 200));
    await expect(createPackPurchase(PURCHASE_INPUT, options(fetch)))
      .rejects.toBeInstanceOf(BillingUnavailableError);
    await expect(createPackPurchase(PURCHASE_INPUT, options(fetch)))
      .resolves.toEqual(PACK_PURCHASE);
    expect(new Headers(fetch.mock.calls[1]?.[1]?.headers).get('idempotency-key'))
      .toBe('top-up-123');
  });
});

describe('getPackPurchase', () => {
  it('reads one purchase by id', async () => {
    const settled = {
      ...PACK_PURCHASE,
      status: 'succeeded',
      checkoutUrl: null,
      settledAt: '2026-12-04T09:05:00.000Z',
      revision: 2,
    };
    const fetch = replying(() => json(settled));
    await expect(getPackPurchase(PURCHASE_ID, options(fetch))).resolves.toEqual(settled);
    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe(`${PURCHASES_URL}/${PURCHASE_ID}`);
    expect(init?.method).toBe('GET');
    expect(init?.cache).toBe('no-store');
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${SECRET_KEY}`);
    expect(new Headers(init?.headers).get('idempotency-key')).toBeNull();
  });

  it('returns null for a purchase this environment does not have', async () => {
    const fetch = replying(() => problem(404, 'NOT_FOUND'));
    await expect(getPackPurchase(PURCHASE_ID, options(fetch))).resolves.toBeNull();
  });

  it('encodes an id that is not a UUID and lets the server answer', async () => {
    const fetch = replying(() => problem(404, 'NOT_FOUND'));
    await expect(getPackPurchase('../packs?x=1', options(fetch))).resolves.toBeNull();
    expect(String(fetch.mock.calls[0]?.[0])).toBe(`${PURCHASES_URL}/..%2Fpacks%3Fx%3D1`);
  });

  it.each(['', undefined, 42])('rejects the purchase id %j before any request', async (purchaseId) => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    await expect(getPackPurchase(purchaseId as string, options(fetch)))
      .rejects.toThrow(TypeError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['a 404 without the NOT_FOUND code', () => new Response('<html>Not found</html>', { status: 404 })],
    ['another status with the NOT_FOUND code', () => problem(500, 'NOT_FOUND')],
  ])('does not read %s as a missing purchase', async (_name, reply) => {
    const fetch = replying(reply);
    await expect(getPackPurchase(PURCHASE_ID, options(fetch)))
      .rejects.toBeInstanceOf(BillingUnavailableError);
  });

  it('fails only the response that carries an unknown status', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(json({ ...PACK_PURCHASE, status: 'refunded' }))
      .mockResolvedValueOnce(json(PACK_PURCHASE));
    await expect(getPackPurchase(PURCHASE_ID, options(fetch)))
      .rejects.toBeInstanceOf(BillingUnavailableError);
    await expect(getPackPurchase(PURCHASE_ID, options(fetch))).resolves.toEqual(PACK_PURCHASE);
  });
});
