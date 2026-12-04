import type {
  ClientExtension,
  ProjectJsonResult,
} from '@authowl/core';
import type { BillingRequestError } from './store';
import {
  decodeCheckoutResult,
  decodePackList,
  decodePortalResult,
  decodePricingCatalog,
  isCurrency,
  type CheckoutResult,
  type PackList,
  type PortalResult,
  type PricingCatalog,
} from './wire';

export type CatalogSnapshot = Readonly<{
  status: 'idle' | 'loading' | 'ready' | 'error';
  catalog: PricingCatalog | null;
  error: BillingRequestError | null;
}>;

/** The Pack list as the client last read it, shared by every reader. */
export type PacksSnapshot = Readonly<{
  status: 'idle' | 'loading' | 'ready' | 'error';
  list: PackList | null;
  error: BillingRequestError | null;
}>;

export type CheckoutParams = Readonly<{
  productId: string;
  currency: string;
  returnPath?: string;
}>;

export type PortalParams = Readonly<{ returnPath?: string }>;

export type PacksParams = Readonly<{ currency?: string }>;

export type CommerceClient = Readonly<{
  products(): Promise<PricingCatalog>;
  /**
   * Read the public list of one-time Packs. With `currency`, only Packs priced
   * in it are returned, each with that single price. The list is cached for 60
   * seconds. A Pack is bought from the application's server, never from here.
   */
  packs(params?: PacksParams): Promise<PackList>;
  getCatalogSnapshot(): CatalogSnapshot;
  /**
   * The unfiltered Pack list that `packs()` last read, with its load state.
   * `subscribeCatalog` listeners are also told when it changes.
   */
  getPacksSnapshot(): PacksSnapshot;
  subscribeCatalog(listener: () => void): () => void;
  checkout(params: CheckoutParams): Promise<CheckoutResult>;
  portal(params?: PortalParams): Promise<PortalResult>;
}>;

type CommercePolicy = Readonly<{
  catalogStaleAfterMs: number;
  catalogMaxResponseBytes: number;
  packsStaleAfterMs: number;
  maxResponseBytes: number;
  requestTimeoutMs: number;
  checkoutTimeoutMs: number;
  portalTimeoutMs: number;
  checkoutPendingRetries: number;
}>;

type CommerceDependencies = Readonly<{
  extension: ClientExtension;
  policy: CommercePolicy;
  requestError(result: Extract<ProjectJsonResult<unknown>, { ok: false }>): BillingRequestError;
  normalizeError(error: unknown): BillingRequestError;
}>;

const IDLE_CATALOG: CatalogSnapshot = Object.freeze({
  status: 'idle',
  catalog: null,
  error: null,
});
const IDLE_PACKS: PacksSnapshot = Object.freeze({
  status: 'idle',
  list: null,
  error: null,
});

type RequestState<T> = Readonly<{
  status: 'loading' | 'ready' | 'error';
  value: T | null;
  error: BillingRequestError | null;
}>;

export function createCommerceClient(dependencies: CommerceDependencies): CommerceClient {
  const { extension, policy } = dependencies;
  const catalogListeners = new Set<() => void>();
  const checkoutRequests = new Map<string, Map<string, Promise<CheckoutResult>>>();
  let catalogSnapshot = IDLE_CATALOG;
  let packsSnapshot = IDLE_PACKS;

  function notify(): void {
    for (const listener of catalogListeners) listener();
  }

  /**
   * Read through a cache: a value younger than `staleAfterMs` is returned
   * without a request, concurrent callers share one request, and every state
   * is published. A failure keeps the value it had.
   */
  function cachedRequest<T>(
    load: () => Promise<T>,
    staleAfterMs: number,
    publish: (state: RequestState<T>) => void,
  ): () => Promise<T> {
    let value: T | null = null;
    let receivedAt = 0;
    let request: Promise<T> | null = null;
    return () => {
      if (value !== null && Date.now() - receivedAt < staleAfterMs) {
        return Promise.resolve(value);
      }
      if (request) return request;
      publish({ status: 'loading', value, error: null });
      const current = load().then((loaded) => {
        value = loaded;
        receivedAt = Date.now();
        publish({ status: 'ready', value, error: null });
        return loaded;
      }).catch((error: unknown) => {
        const normalized = dependencies.normalizeError(error);
        publish({ status: 'error', value, error: normalized });
        throw normalized;
      }).finally(() => {
        if (request === current) request = null;
      });
      request = current;
      return current;
    };
  }

  const products = cachedRequest(async () => {
    const result = await extension.requestProjectJson('/billing/products', {
      method: 'GET',
      timeoutMs: policy.requestTimeoutMs,
      maxResponseBytes: policy.catalogMaxResponseBytes,
      decode: decodePricingCatalog,
    });
    if (!result.ok) throw dependencies.requestError(result);
    return result.data;
  }, policy.catalogStaleAfterMs, ({ status, value, error }) => {
    catalogSnapshot = Object.freeze({ status, catalog: value, error });
    notify();
  });

  // The project request seam carries no query, so one unfiltered list serves
  // every currency.
  const allPacks = cachedRequest(async () => {
    const result = await extension.requestProjectJson('/billing/packs', {
      method: 'GET',
      timeoutMs: policy.requestTimeoutMs,
      maxResponseBytes: policy.catalogMaxResponseBytes,
      decode: decodePackList,
    });
    if (!result.ok) throw dependencies.requestError(result);
    return result.data;
  }, policy.packsStaleAfterMs, ({ status, value, error }) => {
    packsSnapshot = Object.freeze({ status, list: value, error });
    notify();
  });

  function packs(params: PacksParams = {}): Promise<PackList> {
    const currency = params.currency;
    if (currency === undefined) return allPacks();
    if (typeof currency !== 'string' || !isCurrency(currency)) {
      return Promise.reject(new TypeError('currency must be a three-letter uppercase code.'));
    }
    return allPacks().then((list) => Object.freeze({
      ...list,
      packs: pricedIn(list.packs, currency),
    }));
  }

  function checkout(params: CheckoutParams): Promise<CheckoutResult> {
    let currencies = checkoutRequests.get(params.productId);
    if (!currencies) {
      currencies = new Map();
      checkoutRequests.set(params.productId, currencies);
    }
    const existing = currencies.get(params.currency);
    if (existing) return existing;
    const body = params.returnPath === undefined
      ? { productId: params.productId, currency: params.currency }
      : {
        productId: params.productId,
        currency: params.currency,
        returnPath: params.returnPath,
      };
    const request = runCheckout(body).catch((error: unknown) => {
      throw dependencies.normalizeError(error);
    }).finally(() => {
      const active = checkoutRequests.get(params.productId);
      if (active?.get(params.currency) !== request) return;
      active.delete(params.currency);
      if (active.size === 0) checkoutRequests.delete(params.productId);
    });
    currencies.set(params.currency, request);
    return request;
  }

  async function runCheckout(body: Readonly<{
    productId: string;
    currency: string;
    returnPath?: string;
  }>): Promise<CheckoutResult> {
    for (let retry = 0; ; retry += 1) {
      const result = await extension.requestProjectJson('/billing/checkout', {
        method: 'POST',
        body,
        timeoutMs: policy.checkoutTimeoutMs,
        maxResponseBytes: policy.maxResponseBytes,
        decode: decodeCheckoutResult,
      });
      if (!result.ok) throw dependencies.requestError(result);
      if (result.data.status !== 'pending') return result.data;
      if (retry >= policy.checkoutPendingRetries) {
        return Object.freeze({ status: 'pending' });
      }
      await wait(Math.min(result.data.retryAfterSeconds! * 1000, 30_000));
    }
  }

  async function portal(params: PortalParams = {}): Promise<PortalResult> {
    const body = params.returnPath === undefined ? {} : { returnPath: params.returnPath };
    try {
      const result = await extension.requestProjectJson('/billing/portal', {
        method: 'POST',
        body,
        timeoutMs: policy.portalTimeoutMs,
        maxResponseBytes: policy.maxResponseBytes,
        decode: decodePortalResult,
      });
      if (!result.ok) throw dependencies.requestError(result);
      return result.data;
    } catch (error) {
      throw dependencies.normalizeError(error);
    }
  }

  return Object.freeze({
    products,
    packs,
    getCatalogSnapshot: () => catalogSnapshot,
    getPacksSnapshot: () => packsSnapshot,
    subscribeCatalog(listener: () => void) {
      catalogListeners.add(listener);
      return () => catalogListeners.delete(listener);
    },
    checkout,
    portal,
  });
}

/**
 * The items priced in `currency`, each with that single price: the rule the
 * server applies to `?currency=`.
 */
export function pricedIn<T extends Readonly<{ prices: readonly Readonly<{ currency: string }>[] }>>(
  items: readonly T[],
  currency: string,
): readonly T[] {
  return Object.freeze(items.flatMap((item) => {
    const price = item.prices.find((candidate) => candidate.currency === currency);
    return price ? [Object.freeze({ ...item, prices: Object.freeze([price]) })] : [];
  }));
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
