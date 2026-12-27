import {
  AuthOwlAdminApiError,
  AuthOwlAdminNetworkError,
  AuthorizationError,
  createAdminClient,
  type AdminClient,
} from '@authowl/core/server';
import { AuthServiceError, auth, type Session } from '@authowl/next/server';
import type { FeatureParams } from './store';
import {
  decodeEntitlementCheck,
  decodePackPurchase,
  decodePacks,
  type EntitlementDenial,
  type EntitlementCheck,
  type Pack,
  type PackPurchase,
} from './wire';

const FEATURE_PATTERN = /^[a-z0-9_-]{1,128}$/;
const UNAVAILABLE_MESSAGE = 'Billing is unavailable. No feature was granted.';
const PACK_UNAVAILABLE_MESSAGE = 'Billing is unavailable. Retry the Pack request.';
const PURCHASE_UNAVAILABLE_MESSAGE =
  'Billing is unavailable. Retry the Pack purchase with the same idempotency key.';
const PACK_PURCHASE_ERROR_CODES = [
  'PACK_NOT_FOUND',
  'PACK_VERSION_STALE',
  'PACK_ARCHIVED',
  'PACK_CURRENCY_UNAVAILABLE',
  'IDEMPOTENCY_KEY_REUSED',
  'PURCHASE_IN_PROGRESS',
  'BILLING_PERMISSION_REQUIRED',
  'BILLING_NOT_CONNECTED',
  'BILLING_CUSTOMER_ERASED',
  'NOT_FOUND',
] as const;

/** What a rejected Admin API call was doing, for the error a developer reads. */
type AdminCall = Readonly<{
  name: string;
  what: string;
  scope: 'billing:read' | 'billing:write';
  unavailable: string;
}>;

const FEATURE_CHECK: AdminCall = {
  name: 'checkFeature',
  what: 'billing check',
  scope: 'billing:read',
  unavailable: UNAVAILABLE_MESSAGE,
};
const PACK_LIST: AdminCall = {
  name: 'listPacks',
  what: 'Pack list',
  scope: 'billing:read',
  unavailable: PACK_UNAVAILABLE_MESSAGE,
};
const PACK_PURCHASE_LOOKUP: AdminCall = {
  name: 'getPackPurchase',
  what: 'Pack purchase lookup',
  scope: 'billing:read',
  unavailable: PACK_UNAVAILABLE_MESSAGE,
};
const PACK_PURCHASE: AdminCall = {
  name: 'createPackPurchase',
  what: 'Pack purchase',
  scope: 'billing:write',
  unavailable: PURCHASE_UNAVAILABLE_MESSAGE,
};

export type FeatureCheckOptions = Readonly<{
  secretKey?: string;
  apiUrl?: string;
  fetch?: typeof fetch;
}>;

export type FeatureCheckInput = Readonly<{
  feature: string;
  userId?: string;
  organizationId?: string;
}>;

export type ListPacksInput = Readonly<{
  currency?: string;
  /** Also list Packs hidden from the public list. */
  includeUnlisted?: boolean;
}>;

export type CreatePackPurchaseInput = Readonly<{
  /** Required in an organization-billed environment, absent in a user-billed one. */
  organizationId?: string;
  /** The acting user. AuthOwl checks this user's billing authority itself. */
  userId: string;
  sku: string;
  /** The Pack version the buyer saw. A newer current version is refused. */
  version: number;
  currency: string;
  /** Absolute URL on one of the environment's allowed origins, with no query or fragment. */
  returnUrl: string;
  /** 1 to 255 visible ASCII characters. The same key always returns the same purchase. */
  idempotencyKey: string;
}>;

export type PackPurchaseErrorCode = typeof PACK_PURCHASE_ERROR_CODES[number];

/**
 * Billing did not answer, or answered with a rate limit or a server error.
 * Nothing was granted. `retryAfterSeconds` is the server's retry delay when it
 * sent one, otherwise null.
 */
export class BillingUnavailableError extends Error {
  readonly retryAfterSeconds: number | null;

  constructor(
    cause: unknown,
    options: Readonly<{
      /** The server's retry delay in whole seconds, when it sent one. */
      retryAfterSeconds?: number | null;
      /** Replaces the default message, which is about a feature check. */
      message?: string;
    }> = {},
  ) {
    super(options?.message ?? UNAVAILABLE_MESSAGE, { cause });
    this.name = 'BillingUnavailableError';
    this.retryAfterSeconds = options?.retryAfterSeconds ?? null;
  }
}

/**
 * AuthOwl refused to create a Pack purchase. `PURCHASE_IN_PROGRESS` is the one
 * code to retry with the same idempotency key, after `retryAfterSeconds`.
 */
export class PackPurchaseError extends Error {
  readonly code: PackPurchaseErrorCode;
  readonly status: number;
  readonly retryAfterSeconds: number | null;
  readonly requestId: string | null;

  constructor(input: Readonly<{
    code: PackPurchaseErrorCode;
    status: number;
    retryAfterSeconds?: number | null;
    requestId?: string | null;
    cause?: unknown;
  }>) {
    super(`AuthOwl refused the Pack purchase with ${input.code}.`, { cause: input.cause });
    this.name = 'PackPurchaseError';
    this.code = input.code;
    this.status = input.status;
    this.retryAfterSeconds = input.retryAfterSeconds ?? null;
    this.requestId = input.requestId ?? null;
  }
}

export class FeatureDeniedError extends AuthorizationError {
  readonly feature: string;
  readonly denial: EntitlementDenial;

  constructor(check: EntitlementCheck) {
    super('forbidden', 'This feature is not available.');
    this.feature = check.feature;
    this.denial = check.reason ?? 'not_granted';
  }
}

function adminFailure(error: unknown, call: AdminCall): unknown {
  if (error instanceof AuthOwlAdminNetworkError) {
    return new BillingUnavailableError(error, { message: call.unavailable });
  }
  if (!(error instanceof AuthOwlAdminApiError)) return error;

  if (error.status === 401) {
    const calls = `${call.what.charAt(0).toUpperCase()}${call.what.slice(1)}s`;
    return new TypeError(
      `AuthOwl rejected the ${call.what} with ${error.code}. ${calls} need a project secret key with the ${call.scope} scope.`,
      { cause: error },
    );
  }
  if (error.status === 403 && error.code === 'INSUFFICIENT_SCOPE') {
    return new TypeError(
      `This AuthOwl secret key lacks the ${call.scope} scope. A key's scopes are fixed when it is created: create a new secret key with ${call.scope}.`,
      { cause: error },
    );
  }
  if (error.status === 400 || error.status === 403) {
    return new TypeError(
      `AuthOwl rejected the ${call.what} with ${error.code}.`,
      { cause: error },
    );
  }
  if (error.status === 404 || error.status === 429 || error.status >= 500) {
    return new BillingUnavailableError(error, {
      retryAfterSeconds: error.retryAfterSeconds,
      message: call.unavailable,
    });
  }
  return error;
}

/** A rate limit or a server error is an outage even when it names a Pack code. */
function packPurchaseFailure(error: unknown): unknown {
  if (
    error instanceof AuthOwlAdminApiError
    && error.status >= 400
    && error.status < 500
    && error.status !== 429
    && isPackPurchaseErrorCode(error.code)
  ) {
    return new PackPurchaseError({
      code: error.code,
      status: error.status,
      retryAfterSeconds: error.retryAfterSeconds,
      requestId: error.requestId,
      cause: error,
    });
  }
  return adminFailure(error, PACK_PURCHASE);
}

function isPackPurchaseErrorCode(code: string): code is PackPurchaseErrorCode {
  return (PACK_PURCHASE_ERROR_CODES as readonly string[]).includes(code);
}

function adminClient(options: FeatureCheckOptions, call: AdminCall): AdminClient {
  const secretKey = options.secretKey ?? process.env.AUTHOWL_SECRET_KEY;
  if (!secretKey) {
    throw new TypeError(
      `${call.name} needs an AuthOwl secret key with the ${call.scope} scope. Set AUTHOWL_SECRET_KEY or pass secretKey.`,
    );
  }
  const apiUrl = options.apiUrl ?? process.env.AUTHOWL_API_URL;
  return createAdminClient({ secretKey, apiUrl: apiUrl!, fetch: options.fetch });
}

/**
 * Make one Admin API call and decode its answer. `fail` receives a rejected
 * call and either returns the value to resolve with or throws. An answer the
 * decoder refuses is an outage.
 */
async function callAdmin<Result, Value>(
  call: AdminCall,
  options: FeatureCheckOptions,
  send: (admin: AdminClient) => Promise<Result>,
  decode: (result: Result) => Value,
  fail: (error: unknown) => Value = (error) => {
    throw adminFailure(error, call);
  },
): Promise<Value> {
  const admin = adminClient(options, call);
  let result: Result;
  try {
    result = await send(admin);
  } catch (error) {
    return fail(error);
  }
  try {
    return decode(result);
  } catch (error) {
    throw new BillingUnavailableError(error, { message: call.unavailable });
  }
}

function isOrganizationRequired(
  error: unknown,
  input: FeatureCheckInput,
): boolean {
  if (input.userId === undefined || input.organizationId !== undefined) return false;
  if (!(error instanceof TypeError)) return false;
  const cause = error.cause;
  return cause instanceof AuthOwlAdminApiError
    && cause.status === 400
    && cause.code === 'INVALID_REQUEST';
}

function organizationDenied(feature: string): EntitlementCheck {
  return Object.freeze({
    feature,
    allowed: false,
    kind: null,
    balance: null,
    reason: 'no_organization',
    source: 'none',
  });
}

function validateFeature(feature: unknown): asserts feature is string {
  if (typeof feature !== 'string' || !FEATURE_PATTERN.test(feature)) {
    throw new TypeError(`feature must match ${FEATURE_PATTERN.source}.`);
  }
}

/**
 * Make a framework-neutral feature check from any Node server without caching
 * across requests.
 *
 * This entry imports `@authowl/next/server`, so install `@authowl/next` and
 * `next`. Other servers can call `POST /api/v1/billing/check` directly. The
 * secret key comes only from `secretKey` or `AUTHOWL_SECRET_KEY`; a key passed
 * to `initAuth` is not visible here.
 */
export async function checkFeature(
  input: FeatureCheckInput,
  options: FeatureCheckOptions = {},
): Promise<EntitlementCheck> {
  validateFeature(input.feature);
  const body = {
    feature: input.feature,
    ...(input.userId === undefined ? {} : { userId: input.userId }),
    ...(input.organizationId === undefined
      ? {}
      : { organizationId: input.organizationId }),
  };
  return callAdmin(
    FEATURE_CHECK,
    options,
    (admin) => admin.checkBillingFeature({ body }),
    decodeEntitlementCheck,
  );
}

async function sessionCheck(
  feature: string,
  session: NonNullable<Session>,
  options: FeatureCheckOptions | undefined,
): Promise<EntitlementCheck> {
  const input: FeatureCheckInput = {
    feature,
    userId: session.user.id,
    organizationId: session.session.activeOrganizationId ?? undefined,
  };
  try {
    return await checkFeature(input, options);
  } catch (error) {
    // An organization-billed environment without an active organization is a denial.
    if (isOrganizationRequired(error, input)) return organizationDenied(feature);
    throw error;
  }
}

/** Fail closed when the session or billing service is unavailable. */
export async function hasFeature(
  input: FeatureParams,
  options?: FeatureCheckOptions,
): Promise<boolean> {
  validateFeature(input.feature);
  let session: Session;
  try {
    session = await auth();
  } catch (error) {
    if (error instanceof AuthServiceError) return false;
    throw error;
  }
  if (!session) return false;
  try {
    return (await sessionCheck(input.feature, session, options)).allowed;
  } catch (error) {
    if (error instanceof BillingUnavailableError) return false;
    throw error;
  }
}

/**
 * Enforce a feature on the server. A 403 can direct a subject without a billing
 * customer to checkout (`no_customer`) or a subject whose plan lacks the
 * feature to an upgrade (`not_granted`).
 */
export async function requireFeature(
  input: FeatureParams,
  options?: FeatureCheckOptions,
): Promise<EntitlementCheck> {
  validateFeature(input.feature);
  const session = await auth();
  if (!session) {
    throw new AuthorizationError('unauthenticated', 'Authentication is required.');
  }
  const check = await sessionCheck(input.feature, session, options);
  if (!check.allowed) throw new FeatureDeniedError(check);
  return check;
}

/**
 * List the current version of every Pack on sale, from any Node server. Needs a
 * secret key with the `billing:read` scope. With `currency`, only Packs priced
 * in it are returned, each with that single price.
 */
export async function listPacks(
  input: ListPacksInput = {},
  options: FeatureCheckOptions = {},
): Promise<readonly Pack[]> {
  // The server accepts includeUnlisted only as true.
  const query = {
    ...(input.currency === undefined ? {} : { currency: input.currency }),
    ...(input.includeUnlisted === true ? { includeUnlisted: true as const } : {}),
  };
  return callAdmin(
    PACK_LIST,
    options,
    (admin) => admin.listBillingPacks({ query }),
    (result) => decodePacks(result.packs),
  );
}

/**
 * Create a Pack purchase, or return the one the same `idempotencyKey` already
 * created. Needs a secret key with the `billing:write` scope. AuthOwl takes
 * the amount, tax and credits from the Pack version, never from this call.
 *
 * The returned purchase can already be `failed` with a `failureCode` when the
 * payment layer refused the checkout. Retry a `BillingUnavailableError` and a
 * `PURCHASE_IN_PROGRESS` refusal with the same key: no second charge is made.
 */
export async function createPackPurchase(
  input: CreatePackPurchaseInput,
  options: FeatureCheckOptions = {},
): Promise<PackPurchase> {
  // The Admin client checks the key's length and characters. It skips a
  // missing header, so a key that is not a string is refused here.
  if (typeof input.idempotencyKey !== 'string') {
    throw new TypeError('idempotencyKey must be 1 to 255 visible ASCII characters.');
  }
  // Named fields only: the server refuses any other key, such as an amount.
  const body = {
    ...(input.organizationId === undefined ? {} : { organizationId: input.organizationId }),
    userId: input.userId,
    sku: input.sku,
    version: input.version,
    currency: input.currency,
    returnUrl: input.returnUrl,
  };
  return callAdmin(
    PACK_PURCHASE,
    options,
    (admin) => admin.createBillingPackPurchase({
      header: { 'Idempotency-Key': input.idempotencyKey },
      body,
    }),
    decodePackPurchase,
    (error) => {
      throw packPurchaseFailure(error);
    },
  );
}

/**
 * Read one Pack purchase after AuthOwl refreshes its payment state. Returns
 * null when this environment has no such purchase. Needs a secret key with the
 * `billing:read` scope.
 *
 * Grant only when `status` is `succeeded` and the environment, organization,
 * Pack, version, currency and total all equal what you recorded, and key the
 * grant on `environmentId` and `chargeId`. A `failed` purchase can still
 * become `succeeded` while you keep polling.
 */
export async function getPackPurchase(
  purchaseId: string,
  options: FeatureCheckOptions = {},
): Promise<PackPurchase | null> {
  if (typeof purchaseId !== 'string' || purchaseId.length === 0) {
    throw new TypeError('purchaseId must be a non-empty string.');
  }
  return callAdmin<unknown, PackPurchase | null>(
    PACK_PURCHASE_LOOKUP,
    options,
    (admin) => admin.getBillingPackPurchase({ path: { purchaseId } }),
    decodePackPurchase,
    (error) => {
      if (error instanceof AuthOwlAdminApiError
        && error.status === 404
        && error.code === 'NOT_FOUND') return null;
      throw adminFailure(error, PACK_PURCHASE_LOOKUP);
    },
  );
}

export type {
  BillingReason,
  EntitlementCheck,
  EntitlementDenial,
  Pack,
  PackPrice,
  PackPurchase,
  PackPurchaseFailureCode,
  PackPurchaseStatus,
} from './wire';
