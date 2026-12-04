// Test-only helpers and fixtures, not exported from the package.
import type {
  AuthOwlClient,
  ProjectJsonRequest,
  ProjectJsonResult,
  SessionState,
} from '@authowl/core';
import { vi } from 'vitest';
import type { BillingSnapshot } from './index';

export type WireReply = Readonly<{
  status: number;
  body?: unknown;
  retryAfterSeconds?: number | null;
  code?: string | null;
  requestId?: string | null;
}>;

export const USER_ID = '00000000-0000-4000-8000-000000000002';
export const ORG_ID = '00000000-0000-4000-8000-000000000003';
export const NOW = new Date('2026-11-13T10:00:00.000Z').getTime();
export const ALLOWED_LIST = {
  status: 'ok',
  subject: { type: 'user', id: USER_ID },
  source: 'snapshot',
  fetchedAt: '2026-11-13T10:00:00.000Z',
  entitlements: [
    { feature: 'reports', kind: 'boolean', allowed: true, balance: null },
  ],
  subscription: null,
  canManage: true,
};
export const BASELINE: BillingSnapshot = {
  status: 'ready',
  stale: false,
  reason: 'ok',
  entitlements: ALLOWED_LIST.entitlements,
  subscription: ALLOWED_LIST.subscription,
  canManage: ALLOWED_LIST.canManage,
  receivedAt: NOW,
  error: null,
};

export function makeCore(options: Readonly<{
  state?: SessionState;
  replies?: WireReply[];
  handler?: (path: string, request: ProjectJsonRequest<unknown>) => Promise<WireReply>;
}> = {}) {
  let state = options.state ?? sessionState(USER_ID, null);
  const sessionListeners = new Set<() => void>();
  const sessionSubscribe = vi.fn((listener: () => void) => {
    sessionListeners.add(listener);
    return () => sessionListeners.delete(listener);
  });
  const replies = [...(options.replies ?? [ok(ALLOWED_LIST)])];
  const request = vi.fn(async <T>(
    path: string,
    input: ProjectJsonRequest<T>,
  ): Promise<ProjectJsonResult<T>> => {
    const reply = options.handler
      ? await options.handler(path, input as ProjectJsonRequest<unknown>)
      : replies.shift() ?? ok(ALLOWED_LIST);
    if (reply.status >= 200 && reply.status < 300) {
      return { ok: true, data: input.decode(reply.body) };
    }
    return {
      ok: false,
      status: reply.status,
      code: reply.code ?? null,
      requestId: reply.requestId ?? null,
      retryAfterSeconds: reply.retryAfterSeconds ?? null,
    };
  });
  const core = {
    sessionStore: {
      subscribe: sessionSubscribe,
      getSnapshot: () => state,
      refresh: async () => {},
    },
    [Symbol.for('authowl.core.client-extension.v1')]: {
      version: 1,
      requestProjectJson: request,
    },
  } as unknown as AuthOwlClient;
  return {
    core,
    request,
    sessionSubscribe,
    setSession(
      userId: string | null,
      organizationId: string | null,
      stateOptions: Readonly<{ pending?: boolean; error?: boolean; pendingMfa?: boolean }> = {},
    ) {
      state = sessionState(userId, organizationId, stateOptions);
      for (const listener of sessionListeners) listener();
    },
  };
}

export function sessionState(
  userId: string | null,
  organizationId: string | null,
  options: Readonly<{ pending?: boolean; error?: boolean; pendingMfa?: boolean }> = {},
): SessionState {
  return {
    data: userId === null ? null : {
      user: { id: userId },
      session: {
        activeOrganizationId: organizationId,
        pendingMfaEnrollment: options.pendingMfa === true,
      },
    },
    isPending: options.pending === true,
    isRefetching: false,
    error: options.error ? { code: 'SESSION_READ_FAILED' } : null,
    refetch: vi.fn(),
  } as unknown as SessionState;
}

export function ok(body: unknown): WireReply {
  return { status: 200, body };
}

export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

export async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

export function setVisibility(value: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value,
  });
  document.dispatchEvent(new Event('visibilitychange'));
}

export const PACK_PRICE_EGP = {
  currency: 'EGP',
  exponent: 2,
  total: 114_000,
  net: 100_000,
  tax: 14_000,
  taxRateBps: 1_400,
  taxBehavior: 'exclusive',
};
export const PACK_PRICE_USD = {
  currency: 'USD',
  exponent: 2,
  total: 2_500,
  net: 2_500,
  tax: 0,
  taxRateBps: null,
  taxBehavior: null,
};
export const PACK = {
  sku: 'growth',
  version: 3,
  name: 'Growth',
  credits: 5_000,
  listed: true,
  prices: [PACK_PRICE_EGP, PACK_PRICE_USD],
};
export const PACK_EGP_ONLY = {
  sku: 'starter',
  version: 1,
  name: 'Starter',
  credits: 1_000,
  listed: true,
  prices: [{ ...PACK_PRICE_EGP, total: 22_800, net: 20_000, tax: 2_800 }],
};
export const PACK_LIST = {
  status: 'ok',
  environment: 'sandbox',
  packs: [PACK_EGP_ONLY, PACK],
};
export const PURCHASE_ID = '00000000-0000-4000-8000-000000000005';
export const PACK_PURCHASE = {
  id: PURCHASE_ID,
  status: 'open',
  failureCode: null,
  environmentId: '00000000-0000-4000-8000-000000000001',
  environmentType: 'development',
  organizationId: ORG_ID,
  userId: USER_ID,
  pack: { sku: 'growth', version: 3, name: 'Growth', credits: 5_000 },
  price: PACK_PRICE_EGP,
  chargeId: 'ch_fixture',
  checkoutUrl: 'https://pay.example.test/c/fixture',
  returnUrl: 'https://app.example.test/wallet/top-ups/123',
  settledAt: null,
  disputedAt: null,
  checkedAt: '2026-12-04T09:00:01.000Z',
  revision: 1,
  createdAt: '2026-12-04T09:00:00.000Z',
  updatedAt: '2026-12-04T09:00:01.000Z',
};
