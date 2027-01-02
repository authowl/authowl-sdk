import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';

import {
  AuthOwlAdminApiError,
  AuthOwlAdminNetworkError,
  createAdminClient,
  type AdminClient,
  type AdminOperationInput,
  type AdminOperationResult,
} from './admin-client';
import { adminOperations } from './admin-operations.generated';

const SECRET_KEY = ['sk', 'test', '00000000-0000-4000-8000-000000000001', 'A'.repeat(32)].join('_');

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return Response.json(body, init);
}

function createFetch(response: Response): ReturnType<typeof vi.fn<typeof fetch>> {
  return vi.fn<typeof fetch>().mockResolvedValue(response);
}

function userResponse(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'user-1',
    email: 'mona@example.com',
    phone: null,
    name: 'Mona',
    image: null,
    email_verified: false,
    banned: false,
    public_metadata: {},
    private_metadata: {},
    unsafe_metadata: {},
    metadata_version: 0,
    created_at: '2026-07-30T09:00:00.000Z',
    updated_at: '2026-07-30T09:00:00.000Z',
    ...overrides,
  };
}

function messageResponse(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    state: 'queued',
    purpose: 'transactional',
    requested_channel: 'auto',
    actual_channel: null,
    customer_reference: 'order-42',
    masked_recipient: '+20*******890',
    sms: null,
    billing: {
      credential_mode: 'byok',
      unit: null,
      units: null,
      charged_piasters: 0,
      reserved_piasters: 0,
    },
    failure: null,
    created_at: '2026-08-02T09:00:00.000Z',
    updated_at: '2026-08-02T09:00:00.000Z',
    delivered_at: null,
    ...overrides,
  };
}

function roleResponse(permissions: readonly unknown[]): Record<string, unknown> {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    organization_id: 'org-1',
    name: 'admin',
    display_name: 'Admin',
    description: null,
    is_default: false,
    permissions,
    custom_permission_ids: [],
    source: 'project',
  };
}

function packPurchaseResponse(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    status: 'open',
    failureCode: null,
    environmentId: '00000000-0000-4000-8000-000000000001',
    environmentType: 'development',
    organizationId: '33333333-3333-4333-8333-333333333333',
    userId: '44444444-4444-4444-8444-444444444444',
    pack: { sku: 'growth', version: 3, name: 'Growth', credits: 5000 },
    price: {
      currency: 'EGP',
      exponent: 2,
      total: 114_000,
      net: 100_000,
      tax: 14_000,
      taxRateBps: 1400,
      taxBehavior: 'exclusive',
    },
    chargeId: 'ch_fixture',
    checkoutUrl: 'https://pay.example.com/c/fixture',
    returnUrl: 'https://app.example.com/wallet/top-ups/123',
    settledAt: null,
    disputedAt: null,
    checkedAt: '2026-12-04T09:00:01.000Z',
    revision: 1,
    createdAt: '2026-12-04T09:00:00.000Z',
    updatedAt: '2026-12-04T09:00:01.000Z',
    ...overrides,
  };
}

const EMAIL_ID = '5f0c2a8e-3b1d-4c6e-9a7f-2d4b6e8f0a1c';
const ENVIRONMENT_ID = '00000000-0000-4000-8000-000000000001';

function emailResponse(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: EMAIL_ID,
    status: 'delivered',
    settled: true,
    from: 'Acme <hello@acme.example>',
    to: ['mona@example.com'],
    cc: [],
    bcc: [],
    replyTo: null,
    subject: 'Your receipt',
    templateId: null,
    scheduledAt: null,
    createdAt: '2026-12-06T09:00:00.000Z',
    sentAt: null,
    events: [{ type: 'delivery', occurredAt: '2026-12-06T09:00:02.000Z' }],
    environmentId: ENVIRONMENT_ID,
    environmentType: 'development',
    ...overrides,
  };
}

const PACK_PURCHASE_BODY = {
  userId: '44444444-4444-4444-8444-444444444444',
  sku: 'growth',
  version: 3,
  currency: 'EGP',
  returnUrl: 'https://app.example.com/wallet/top-ups/123',
};

afterEach(() => {
  vi.useRealTimers();
});

describe('createAdminClient', () => {
  it('rejects a successful payload that violates the generated response schema', async () => {
    const invalid = userResponse();
    delete invalid.id;
    const fetchMock = createFetch(jsonResponse(invalid, { status: 201 }));
    const admin = createAdminClient({
      secretKey: SECRET_KEY,
      apiUrl: 'https://auth.example.com',
      fetch: fetchMock,
    });

    await expect(
      admin.createUser({ body: { email: 'mona@example.com', name: 'Mona' } }),
    ).rejects.toMatchObject({
      name: 'AuthOwlAdminNetworkError',
      kind: 'invalid_response',
    });
  });

  it('rejects a declared response larger than the Admin API bound', async () => {
    const fetchMock = createFetch(new Response('{}', {
      headers: {
        'content-length': String(2 * 1024 * 1024),
        'content-type': 'application/json',
      },
    }));
    const admin = createAdminClient({
      secretKey: SECRET_KEY,
      apiUrl: 'https://auth.example.com',
      fetch: fetchMock,
    });

    await expect(admin.listUsers()).rejects.toMatchObject({
      name: 'AuthOwlAdminNetworkError',
      kind: 'response_too_large',
    });
  });

  it('times out even when a custom fetch ignores its abort signal', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn<typeof fetch>(() => new Promise<Response>(() => {}));
    const admin = createAdminClient({
      secretKey: SECRET_KEY,
      apiUrl: 'https://auth.example.com',
      fetch: fetchMock,
    });
    const request = admin.listUsers();
    const assertion = expect(request).rejects.toMatchObject({
      name: 'AuthOwlAdminNetworkError',
      kind: 'timeout',
    });

    await vi.advanceTimersByTimeAsync(10_000);
    await assertion;
    expect(fetchMock.mock.calls[0]![1]?.signal?.aborted).toBe(true);
  });

  it('calls the versioned API with bearer auth and typed query parameters', async () => {
    const responseBody = { data: [], next_cursor: null };
    const fetchMock = createFetch(jsonResponse(responseBody));
    const admin = createAdminClient({
      secretKey: SECRET_KEY,
      apiUrl: 'http://localhost:3010',
      fetch: fetchMock,
    });

    const result = await admin.listUsers({ query: { limit: 25, cursor: 'next value', query: 'Mona' } });

    expect(result).toEqual(responseBody);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(
      'http://localhost:3010/api/v1/users?limit=25&cursor=next+value&query=Mona',
    );
    expect(init?.method).toBe('GET');
    expect(init?.cache).toBe('no-store');
    expect(init?.redirect).toBe('error');
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${SECRET_KEY}`);
  });

  it('accepts billing:manage in an organization role list response', async () => {
    const responseBody = {
      data: [roleResponse(['organization:update', 'billing:manage'])],
      next_cursor: null,
    };
    const admin = createAdminClient({
      secretKey: SECRET_KEY,
      apiUrl: 'https://auth.example.com',
      fetch: createFetch(jsonResponse(responseBody)),
    });

    await expect(admin.listOrganizationRoles({
      path: { organizationId: 'org-1' },
    })).resolves.toEqual(responseBody);
  });

  it('returns an unknown well-formed organization permission unchanged', async () => {
    const responseBody = {
      data: [roleResponse(['reports-v2:bulk_export'])],
      next_cursor: null,
    };
    const admin = createAdminClient({
      secretKey: SECRET_KEY,
      apiUrl: 'https://auth.example.com',
      fetch: createFetch(jsonResponse(responseBody)),
    });

    const result = await admin.listOrganizationRoles({
      path: { organizationId: 'org-1' },
    });

    expect(result).toEqual(responseBody);
    expect(result.data[0]?.permissions).toEqual(['reports-v2:bulk_export']);
  });

  it.each([1, '', 'BILLING MANAGE', 'org:sys_admin:read'])(
    'rejects a malformed organization permission in a response: %j',
    async (permission) => {
      const fetchMock = createFetch(jsonResponse({
        data: [roleResponse([permission])],
        next_cursor: null,
      }));
      const admin = createAdminClient({
        secretKey: SECRET_KEY,
        apiUrl: 'https://auth.example.com',
        fetch: fetchMock,
      });

      await expect(admin.listOrganizationRoles({
        path: { organizationId: 'org-1' },
      })).rejects.toMatchObject({
        name: 'AuthOwlAdminNetworkError',
        kind: 'invalid_response',
      });
    },
  );

  it('keeps non-open response enums closed', async () => {
    const responseBody = {
      data: [{
        ...roleResponse(['organization:update']),
        source: 'project:other',
      }],
      next_cursor: null,
    };
    const admin = createAdminClient({
      secretKey: SECRET_KEY,
      apiUrl: 'https://auth.example.com',
      fetch: createFetch(jsonResponse(responseBody)),
    });

    await expect(admin.listOrganizationRoles({
      path: { organizationId: 'org-1' },
    })).rejects.toMatchObject({
      name: 'AuthOwlAdminNetworkError',
      kind: 'invalid_response',
    });
  });

  it('serializes request bodies without putting the secret in the URL', async () => {
    const responseBody = userResponse();
    const fetchMock = createFetch(jsonResponse(responseBody, { status: 201 }));
    const admin = createAdminClient({
      secretKey: SECRET_KEY,
      apiUrl: 'https://auth.example.com/api/v1/',
      fetch: fetchMock,
    });

    await admin.createUser({ body: { email: 'mona@example.com', name: 'Mona' } });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe('https://auth.example.com/api/v1/users');
    expect(String(url)).not.toContain(SECRET_KEY);
    expect(new Headers(init?.headers).get('content-type')).toBe('application/json');
    expect(init?.body).toBe(JSON.stringify({ email: 'mona@example.com', name: 'Mona' }));
  });

  it('sends messages with a typed idempotency header owned by the operation', async () => {
    const responseBody = messageResponse();
    const fetchMock = createFetch(jsonResponse(responseBody, { status: 202 }));
    const admin = createAdminClient({
      secretKey: SECRET_KEY,
      apiUrl: 'https://auth.example.com',
      fetch: fetchMock,
    });

    const result = await admin.sendMessage({
      header: { 'Idempotency-Key': 'order-42-shipped' },
      body: {
        to: '+201001234567',
        channel: 'auto',
        purpose: 'transactional',
        template: 'order_shipped',
        locale: 'ar',
        variables: { orderNumber: '42' },
        customerReference: 'order-42',
      },
    });

    expect(result).toEqual(responseBody);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe('https://auth.example.com/api/v1/messages');
    const headers = new Headers(init?.headers);
    expect(headers.get('idempotency-key')).toBe('order-42-shipped');
    expect(headers.get('authorization')).toBe(`Bearer ${SECRET_KEY}`);
  });

  it.each(['', 'x'.repeat(256), 'line\nbreak'])(
    'rejects an unsafe messaging idempotency key before fetch: %j',
    async (idempotencyKey) => {
      const fetchMock = createFetch(jsonResponse(messageResponse(), { status: 202 }));
      const admin = createAdminClient({
        secretKey: SECRET_KEY,
        apiUrl: 'https://auth.example.com',
        fetch: fetchMock,
      });

      await expect(admin.sendMessage({
        header: { 'Idempotency-Key': idempotencyKey },
        body: {
          to: '+201001234567',
          template: 'order_shipped',
          variables: {},
        },
      })).rejects.toThrow('Idempotency-Key');
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([201, 200] as const)('creates or replays a Pack purchase with its idempotency header: %i', async (status) => {
    const responseBody = packPurchaseResponse();
    const fetchMock = createFetch(jsonResponse(responseBody, { status }));
    const admin = createAdminClient({
      secretKey: SECRET_KEY,
      apiUrl: 'https://auth.example.com',
      fetch: fetchMock,
    });
    const body = {
      organizationId: '33333333-3333-4333-8333-333333333333',
      userId: '44444444-4444-4444-8444-444444444444',
      sku: 'growth',
      version: 3,
      currency: 'EGP',
      returnUrl: 'https://app.example.com/wallet/top-ups/123',
    };

    const result = await admin.createBillingPackPurchase({
      header: { 'Idempotency-Key': 'top-up-123' },
      body,
    });

    expect(result).toEqual(responseBody);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe('https://auth.example.com/api/v1/billing/pack-purchases');
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('idempotency-key')).toBe('top-up-123');
    expect(init?.body).toBe(JSON.stringify(body));
  });

  it('lists Packs with the declared query and reads one purchase by id', async () => {
    const list = {
      environmentId: '00000000-0000-4000-8000-000000000001',
      environmentType: 'production',
      packs: [{
        sku: 'growth',
        version: 3,
        name: 'Growth',
        credits: 5000,
        listed: false,
        prices: [packPurchaseResponse().price],
      }],
    };
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(list))
      .mockResolvedValueOnce(jsonResponse(packPurchaseResponse({ status: 'succeeded' })));
    const admin = createAdminClient({
      secretKey: SECRET_KEY,
      apiUrl: 'https://auth.example.com',
      fetch: fetchMock,
    });

    await expect(admin.listBillingPacks({ query: { currency: 'EGP', includeUnlisted: true } }))
      .resolves.toEqual(list);
    await expect(admin.getBillingPackPurchase({
      path: { purchaseId: '22222222-2222-4222-8222-222222222222' },
    })).resolves.toMatchObject({ status: 'succeeded' });

    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      'https://auth.example.com/api/v1/billing/packs?currency=EGP&includeUnlisted=true',
    );
    expect(String(fetchMock.mock.calls[1]![0])).toBe(
      'https://auth.example.com/api/v1/billing/pack-purchases/22222222-2222-4222-8222-222222222222',
    );
  });

  it.each([
    ['empty', ''],
    ['256 characters', 'k'.repeat(256)],
    ['a space', 'top up 123'],
    ['a line break', 'top-up\n123'],
    ['a non-ASCII character', 'top-up-\u0661'],
    ['not a string', 123],
  ])('rejects a Pack purchase idempotency key that is %s before fetch', async (_case, idempotencyKey) => {
    const fetchMock = createFetch(jsonResponse(packPurchaseResponse(), { status: 201 }));
    const admin = createAdminClient({
      secretKey: SECRET_KEY,
      apiUrl: 'https://auth.example.com',
      fetch: fetchMock,
    });

    await expect(admin.createBillingPackPurchase({
      header: { 'Idempotency-Key': idempotencyKey as string },
      body: PACK_PURCHASE_BODY,
    })).rejects.toThrow(TypeError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['k', 'k'.repeat(255), '!~:top-up/123'])(
    'sends the Pack purchase idempotency key %j',
    async (idempotencyKey) => {
      const fetchMock = createFetch(jsonResponse(packPurchaseResponse(), { status: 201 }));
      const admin = createAdminClient({
        secretKey: SECRET_KEY,
        apiUrl: 'https://auth.example.com',
        fetch: fetchMock,
      });

      await admin.createBillingPackPurchase({
        header: { 'Idempotency-Key': idempotencyKey },
        body: PACK_PURCHASE_BODY,
      });
      expect(new Headers(fetchMock.mock.calls[0]![1]?.headers).get('idempotency-key'))
        .toBe(idempotencyKey);
    },
  );

  it('keeps a space in a messaging idempotency key, whose operation declares no pattern', async () => {
    expect(adminOperations.createBillingPackPurchase.headerPatterns)
      .toEqual({ 'Idempotency-Key': '^[!-~]+$' });
    expect(adminOperations.sendMessage).not.toHaveProperty('headerPatterns');
    const fetchMock = createFetch(jsonResponse(messageResponse(), { status: 202 }));
    const admin = createAdminClient({
      secretKey: SECRET_KEY,
      apiUrl: 'https://auth.example.com',
      fetch: fetchMock,
    });

    await admin.sendMessage({
      header: { 'Idempotency-Key': 'order 42 shipped' },
      body: { to: '+201001234567', template: 'order_shipped', variables: {} },
    });
    expect(new Headers(fetchMock.mock.calls[0]![1]?.headers).get('idempotency-key'))
      .toBe('order 42 shipped');
  });

  it('implements every header pattern the generated operations declare', async () => {
    // One valid sample per pattern the generator allows; the generator list is the source.
    const samples = new Map([['^[!-~]+$', 'top-up-123']]);
    const generator = readFileSync(
      fileURLToPath(new URL('../../../scripts/generate-admin-api.mjs', import.meta.url)),
      'utf8',
    );
    const allowlist = /const HEADER_PARAMETER_PATTERNS = new Set\(\[(.*)\]\);/.exec(generator)?.[1];
    expect(allowlist).toBeDefined();
    const allowed = [...allowlist!.matchAll(/'([^']+)'/g)].map((match) => match[1]!);
    expect(allowed.sort()).toEqual([...samples.keys()].sort());
    const declared = Object.entries(adminOperations).flatMap(([operationId, operation]) => (
      'headerPatterns' in operation
        ? Object.values(operation.headerPatterns).map((pattern) => [operationId, pattern] as const)
        : []
    ));
    expect(declared).toEqual([
      ['sendEmail', '^[!-~]+$'],
      ['createBillingPackPurchase', '^[!-~]+$'],
    ]);
    for (const [, pattern] of declared) expect(samples.has(pattern), pattern).toBe(true);
  });

  it.each([
    ['an unknown purchase status', { status: 'refunded' }],
    ['an unknown tax behavior', { price: { ...(packPurchaseResponse().price as object), taxBehavior: 'reverse' } }],
  ])('rejects a Pack purchase response with %s', async (_case, overrides) => {
    const admin = createAdminClient({
      secretKey: SECRET_KEY,
      apiUrl: 'https://auth.example.com',
      fetch: createFetch(jsonResponse(packPurchaseResponse(overrides))),
    });

    await expect(admin.getBillingPackPurchase({
      path: { purchaseId: '22222222-2222-4222-8222-222222222222' },
    })).rejects.toMatchObject({ name: 'AuthOwlAdminNetworkError', kind: 'invalid_response' });
  });

  it.each([
    [200, { id: EMAIL_ID, status: 'accepted', scheduledAt: null }],
    [202, { id: EMAIL_ID, status: 'scheduled', scheduledAt: '2026-12-07T09:00:00.000Z' }],
  ] as const)('sends an email with its idempotency header and reads a %i', async (status, answer) => {
    const responseBody = { ...answer, environmentId: ENVIRONMENT_ID, environmentType: 'production' };
    const fetchMock = createFetch(jsonResponse(responseBody, { status }));
    const admin = createAdminClient({
      secretKey: SECRET_KEY,
      apiUrl: 'https://auth.example.com',
      fetch: fetchMock,
    });
    const body = {
      from: 'Acme <hello@acme.example>',
      to: 'mona@example.com',
      subject: 'Your receipt',
      text: 'Thanks for your order.',
    };

    await expect(admin.sendEmail({ header: { 'Idempotency-Key': 'receipt-42' }, body }))
      .resolves.toEqual(responseBody);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe('https://auth.example.com/api/v1/emails');
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('idempotency-key')).toBe('receipt-42');
    expect(init?.body).toBe(JSON.stringify(body));
  });

  it('refuses an email idempotency key with a space before fetch', async () => {
    const fetchMock = createFetch(jsonResponse({}));
    const admin = createAdminClient({
      secretKey: SECRET_KEY,
      apiUrl: 'https://auth.example.com',
      fetch: fetchMock,
    });

    await expect(admin.sendEmail({
      header: { 'Idempotency-Key': 'receipt 42' },
      body: { from: 'hello@acme.example', to: 'mona@example.com', templateId: EMAIL_ID },
    })).rejects.toThrow(TypeError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reads one email with every nullable field null, and cancels a schedule', async () => {
    const cancelled = {
      id: EMAIL_ID,
      status: 'cancelled',
      environmentId: ENVIRONMENT_ID,
      environmentType: 'development',
    };
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(emailResponse({ events: [] })))
      .mockResolvedValueOnce(jsonResponse(cancelled));
    const admin = createAdminClient({
      secretKey: SECRET_KEY,
      apiUrl: 'https://auth.example.com',
      fetch: fetchMock,
    });

    await expect(admin.getEmail({ path: { emailId: EMAIL_ID } }))
      .resolves.toEqual(emailResponse({ events: [] }));
    await expect(admin.cancelScheduledEmail({ path: { emailId: EMAIL_ID } }))
      .resolves.toEqual(cancelled);

    expect(String(fetchMock.mock.calls[0]![0])).toBe(`https://auth.example.com/api/v1/emails/${EMAIL_ID}`);
    expect(fetchMock.mock.calls[0]![1]?.method).toBe('GET');
    expect(String(fetchMock.mock.calls[1]![0])).toBe(
      `https://auth.example.com/api/v1/emails/${EMAIL_ID}/cancel`,
    );
    expect(fetchMock.mock.calls[1]![1]?.method).toBe('POST');
    expect(new Headers(fetchMock.mock.calls[1]![1]?.headers).has('idempotency-key')).toBe(false);
  });

  it('leaves out a field that a newer server added, at any depth, and keeps the rest', async () => {
    const { price } = packPurchaseResponse() as { price: object };
    const admin = createAdminClient({
      secretKey: SECRET_KEY,
      apiUrl: 'https://auth.example.com',
      fetch: createFetch(jsonResponse(packPurchaseResponse({ internalNote: 'x', price: { ...price, added: { a: 1 } } }))),
    });

    await expect(admin.getBillingPackPurchase({
      path: { purchaseId: '22222222-2222-4222-8222-222222222222' },
    })).resolves.toEqual(packPurchaseResponse());
  });

  it.each([
    ['one a newer server added', 'organization.archived', true],
    ['a text that is no event type', 'Organization Archived', false],
  ])('reads a webhook endpoint with an event type it does not know: %s', async (_case, type, accepted) => {
    const endpoint = {
      id: '22222222-2222-4222-8222-222222222222', url: 'https://app.example.com/hooks', events: ['user.created', type],
      status: 'active', created_at: '2026-12-06T09:00:00.000Z', updated_at: '2026-12-06T09:00:00.000Z',
      held_to_release: 2, held_expired: 0,
    };
    const answer = createAdminClient({
      secretKey: SECRET_KEY,
      apiUrl: 'https://auth.example.com',
      fetch: createFetch(jsonResponse(endpoint)),
    }).resumeWebhookEndpoint({ path: { webhookId: endpoint.id } });

    if (accepted) await expect(answer).resolves.toEqual(endpoint);
    else await expect(answer).rejects.toMatchObject({ kind: 'invalid_response' });
  });

  it.each([
    ['an unknown environment type', { environmentType: 'staging' }],
    ['a missing nullable field', { replyTo: undefined }],
  ])('rejects an email response with %s', async (_case, overrides) => {
    const admin = createAdminClient({
      secretKey: SECRET_KEY,
      apiUrl: 'https://auth.example.com',
      fetch: createFetch(jsonResponse(emailResponse(overrides))),
    });

    await expect(admin.getEmail({ path: { emailId: EMAIL_ID } }))
      .rejects.toMatchObject({ name: 'AuthOwlAdminNetworkError', kind: 'invalid_response' });
  });

  it('encodes path parameters and returns undefined for a documented 204', async () => {
    const fetchMock = createFetch(new Response(null, { status: 204 }));
    const admin = createAdminClient({
      secretKey: SECRET_KEY,
      apiUrl: 'http://127.0.0.1:3010',
      fetch: fetchMock,
    });

    const result = await admin.deleteUser({ path: { userId: 'user/with spaces' } });

    expect(result).toBeUndefined();
    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      'http://127.0.0.1:3010/api/v1/users/user%2Fwith%20spaces',
    );
  });

  it('exposes structured problem details, request ID, and retry delay', async () => {
    const problem = {
      type: 'https://docs.authowl.dev/errors/rate-limited',
      title: 'Rate limit exceeded',
      status: 429,
      detail: 'Try again later.',
      instance: 'urn:authowl:request:req-123',
      code: 'RATE_LIMITED',
    };
    const fetchMock = createFetch(
      jsonResponse(problem, {
        status: 429,
        headers: { 'content-type': 'application/problem+json', 'retry-after': '12', 'x-request-id': 'req-123' },
      }),
    );
    const admin = createAdminClient({ secretKey: SECRET_KEY, apiUrl: 'https://auth.example.com', fetch: fetchMock });

    const error = await admin.listUsers().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AuthOwlAdminApiError);
    expect(error).toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
      requestId: 'req-123',
      retryAfter: '12',
      retryAfterSeconds: 12,
      problem,
      message: 'Try again later.',
    });
    expect(JSON.stringify(error)).not.toContain(SECRET_KEY);
  });

  it.each([
    ['2', 2],
    ['0', 1],
    ['86400', 86_400],
    ['999999', 86_400],
    ['99999999999', 86_400],
    ['1.5', null],
    ['-3', null],
    ['soon', null],
    ['Fri, 04 Dec 2026 09:00:00 GMT', null],
    [undefined, null],
  ])('reads Retry-After %j as %j whole seconds', async (header, expected) => {
    const fetchMock = createFetch(new Response('rate limited', {
      status: 429,
      headers: header === undefined ? {} : { 'retry-after': header },
    }));
    const admin = createAdminClient({ secretKey: SECRET_KEY, apiUrl: 'https://auth.example.com', fetch: fetchMock });

    const error = await admin.listUsers().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AuthOwlAdminApiError);
    expect((error as AuthOwlAdminApiError).retryAfterSeconds).toBe(expected);
  });

  it.each([['12', 12], [undefined, null]])(
    'gives an error built with retryAfter %j the retry delay %j',
    (retryAfter, expected) => {
      const error = new AuthOwlAdminApiError({
        status: 429,
        code: 'RATE_LIMITED',
        problem: {
          type: 'about:blank',
          title: 'Rate limit exceeded',
          status: 429,
          detail: 'Try again later.',
          instance: 'urn:authowl:request:req-123',
          code: 'RATE_LIMITED',
        },
        retryAfter,
      });
      expect(error.retryAfter).toBe(retryAfter);
      expect(error.retryAfterSeconds).toBe(expected);
    },
  );

  it('uses a stable fallback for non-JSON API errors', async () => {
    const fetchMock = createFetch(new Response('upstream error', { status: 502 }));
    const admin = createAdminClient({ secretKey: SECRET_KEY, apiUrl: 'https://auth.example.com', fetch: fetchMock });

    await expect(admin.listUsers()).rejects.toMatchObject({
      name: 'AuthOwlAdminApiError',
      status: 502,
      code: 'UNKNOWN_ERROR',
    });
  });

  it('wraps transport failures without retaining their message or the key', async () => {
    const cause = new Error(`failed while using ${SECRET_KEY}`);
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(cause);
    const admin = createAdminClient({ secretKey: SECRET_KEY, apiUrl: 'https://auth.example.com', fetch: fetchMock });

    const error = await admin.listUsers().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AuthOwlAdminNetworkError);
    expect((error as Error).message).not.toContain(SECRET_KEY);
    expect(error).toMatchObject({ kind: 'network' });
    expect(JSON.stringify(error)).not.toContain(SECRET_KEY);
  });

  it('classifies aborts without retaining the underlying error', async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn<typeof fetch>(() => new Promise<Response>(() => {}));
    const admin = createAdminClient({ secretKey: SECRET_KEY, apiUrl: 'https://auth.example.com', fetch: fetchMock });
    const request = admin.listUsers({ signal: controller.signal });
    controller.abort();

    await expect(request).rejects.toMatchObject({
      name: 'AuthOwlAdminNetworkError',
      kind: 'aborted',
    });
  });

  it('classifies malformed success payloads as invalid responses', async () => {
    const fetchMock = createFetch(
      new Response('not JSON', { status: 200, headers: { 'content-type': 'application/json' } }),
    );
    const admin = createAdminClient({ secretKey: SECRET_KEY, apiUrl: 'https://auth.example.com', fetch: fetchMock });

    await expect(admin.listUsers()).rejects.toMatchObject({
      name: 'AuthOwlAdminNetworkError',
      kind: 'invalid_response',
    });
  });

  it.each([
    ['publishable key', ['pk', 'test', '00000000-0000-4000-8000-000000000001', 'A'.repeat(32)].join('_'), 'https://auth.example.com'],
    ['insecure remote URL', SECRET_KEY, 'http://auth.example.com'],
    ['URL credentials', SECRET_KEY, 'https://admin:password@auth.example.com'],
    ['unexpected base path', SECRET_KEY, 'https://auth.example.com/custom'],
  ])('rejects invalid configuration: %s', (_case, secretKey, apiUrl) => {
    expect(() => createAdminClient({ secretKey, apiUrl })).toThrow();
  });

  it('refuses to construct the secret-key client in a browser document', () => {
    vi.stubGlobal('window', { document: {} });
    try {
      expect(() =>
        createAdminClient({ secretKey: SECRET_KEY, apiUrl: 'https://auth.example.com' }),
      ).toThrow('must not be called in a browser');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('exposes every generated operation plus the typed request method', () => {
    const admin = createAdminClient({
      secretKey: SECRET_KEY,
      apiUrl: 'https://auth.example.com',
      fetch: createFetch(jsonResponse({})),
    });

    expect(Object.keys(admin).sort()).toEqual([...Object.keys(adminOperations), 'request'].sort());
    expect(Object.isFrozen(admin)).toBe(true);
  });

  it('keeps operation inputs and results contract-typed', () => {
    expectTypeOf<AdminOperationResult<'listUsers'>>().toMatchTypeOf<{
      readonly data: readonly unknown[];
      readonly next_cursor: string | null;
    }>();
    expectTypeOf<'reports:export'>().not.toMatchTypeOf<
      AdminOperationInput<'createOrganizationRole'>['body']['permissions'][number]
    >();

    const assertOperationInputs = (admin: AdminClient) => {
      void admin.getUser({ path: { userId: 'user-1' } });
      void admin.updateUserMetadata({
        path: { userId: 'user-1' },
        body: { expected_version: 0, public_metadata: { locale: 'ar' } },
      });
      void admin.getSession({ path: { sessionId: 'session-1' } });
      void admin.updateSessionMetadata({
        path: { sessionId: 'session-1' },
        body: { expected_version: 0, metadata: { checkout: 'review' } },
      });
      void admin.listUsers({ query: { limit: 10 } });
      void admin.sendMessage({
        header: { 'Idempotency-Key': 'order-42' },
        body: {
          to: '+201001234567',
          template: 'order_shipped',
          variables: { orderNumber: '42' },
        },
      });
      void admin.createOrganizationRole({
        path: { organizationId: 'org-1' },
        body: {
          name: 'billing_admin',
          permissions: ['billing:manage'],
        },
      });
      void admin.listBillingPacks();
      void admin.listBillingPacks({ query: { currency: 'EGP', includeUnlisted: true } });
      void admin.createBillingPackPurchase({
        header: { 'Idempotency-Key': 'top-up-123' },
        body: {
          userId: 'user-1',
          sku: 'growth',
          version: 3,
          currency: 'EGP',
          returnUrl: 'https://app.example.com/wallet',
        },
      });
      void admin.getBillingPackPurchase({ path: { purchaseId: 'purchase-1' } });
      // @ts-expect-error includeUnlisted is sent only as true.
      void admin.listBillingPacks({ query: { includeUnlisted: false } });
      // @ts-expect-error createBillingPackPurchase requires an explicit idempotency header.
      void admin.createBillingPackPurchase({ body: { userId: 'user-1', sku: 'growth', version: 3, currency: 'EGP', returnUrl: 'https://app.example.com/wallet' } });
      void admin.createBillingPackPurchase({
        header: { 'Idempotency-Key': 'top-up-123' },
        // @ts-expect-error the client never supplies an amount.
        body: { userId: 'user-1', sku: 'growth', version: 3, currency: 'EGP', returnUrl: 'https://app.example.com/wallet', amount: 1 },
      });
      // @ts-expect-error getUser requires its generated path parameters.
      void admin.getUser();
      // @ts-expect-error listUsers has no request body.
      void admin.listUsers({ body: {} });
      // @ts-expect-error sendMessage requires an explicit idempotency header.
      void admin.sendMessage({ body: { to: '+201001234567', template: 'x', variables: {} } });
    };
    void assertOperationInputs;
  });
});

it.each(['', 'eu-de_'])('accepts a secret key with optional region %s', (region) => {
  const key = `sk_test_${region}00000000-0000-4000-8000-000000000001_${'A'.repeat(32)}`;
  expect(() => createAdminClient({ secretKey: key, apiUrl: 'https://auth.example.com' })).not.toThrow();
});

it.each(['K', '-eu', 'eu-', 'a'.repeat(25)])('rejects malformed secret region %s', (region) => {
  const key = `sk_test_${region}_00000000-0000-4000-8000-000000000001_${'A'.repeat(32)}`;
  expect(() => createAdminClient({ secretKey: key, apiUrl: 'https://auth.example.com' })).toThrow('secretKey is malformed');
});
