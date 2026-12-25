# @authowl/billing

Pricing, checkout, customer portal components, feature entitlements and one-time
Packs for AuthOwl Billing.

## Install

Install the package and the peers used by your application:

```bash
pnpm add @authowl/billing @authowl/core @authowl/react @authowl/next react next
```

The React and Next peers are optional. Install only the integrations you use.

## Client

```ts test="client"
import { createAuthOwlClient, resolveConfig } from '@authowl/core';
import { createBillingClient } from '@authowl/billing';

const core = createAuthOwlClient(resolveConfig({
  publishableKey: process.env.AUTHOWL_PUBLISHABLE_KEY!,
  apiUrl: process.env.AUTHOWL_API_URL!,
}));
const billing = createBillingClient(core);

export async function beginCheckout() {
  const catalog = await billing.products();
  const firstProduct = catalog.products[0];
  if (!firstProduct || !catalog.defaultCurrency) return;
  const result = await billing.checkout({
    productId: firstProduct.id,
    currency: catalog.defaultCurrency,
    returnPath: '/account',
  });
  if (result.status === 'redirect') window.location.assign(result.url);
}

export async function openBillingPortal() {
  const result = await billing.portal({ returnPath: '/account' });
  if (result.status === 'redirect') window.location.assign(result.url);
}

const unsubscribe = billing.subscribe(() => {
  const reportsAllowed = billing.has({ feature: 'reports' });
});
const live = await billing.check({ feature: 'exports' });
await billing.refresh();
unsubscribe();
```

`has()` fails closed. It returns false while loading, after an error, when the
snapshot is stale for 60 seconds, when signed out, for every non `ok` reason,
and for an unknown feature. Until something subscribes, `has()` returns false
and `refresh()` does nothing. `check()` works without a subscription.

## React

```tsx test="react"
import '@authowl/billing/styles.css';
import {
  Protect as BillingProtect,
  useEntitlements,
} from '@authowl/billing/react';
import {
  CheckoutButton,
  CustomerPortalLink,
  PricingTable,
  useCheckout,
  useCheckoutReturn,
  useCustomerPortal,
  usePricing,
} from '@authowl/billing/react/commerce';
import type { BillingAppearance, BillingElements } from '@authowl/billing/react/commerce';
import { Protect as RoleProtect } from '@authowl/react';

const elements: BillingElements = { 'pricing-card': 'app-plan' };
const appearance: BillingAppearance = { elements };

export function Plans() {
  const pricing = usePricing();
  const checkout = useCheckout();
  const checkoutReturn = useCheckoutReturn();
  const portal = useCustomerPortal();

  return (
    <>
      <PricingTable appearance={appearance} signInUrl="/sign-in" />
      <CheckoutButton productId="starter">Choose Starter</CheckoutButton>
      <CustomerPortalLink>Open billing settings</CustomerPortalLink>
      <output>
        {pricing.status} {checkout.status} {checkoutReturn.status} {portal.status}
      </output>
    </>
  );
}

export function Reports() {
  const {
    entitlements,
    has,
    isLoading,
    isStale,
    reason,
    error,
    refresh,
    check,
  } = useEntitlements();

  return (
    <RoleProtect role="admin">
      <BillingProtect feature="reports" fallback={<p>Upgrade to view reports.</p>}>
        <p>Reports are available.</p>
      </BillingProtect>
    </RoleProtect>
  );
}
```

`Protect` renders its fallback during server rendering, hydration, loading,
errors, stale data, signed out and pending MFA states, every non `ok` reason, a
denied row, and an unknown feature. It is advisory UI only. Enforce access on
the server. Alias one or both `Protect` imports when billing and role or
permission gates appear in the same file.

`useEntitlements()` exposes the current `entitlements`, snapshot based `has`,
`isLoading`, `isStale`, `reason`, `error`, `refresh`, and live `check` fields.
Keep one hook mounted in a layout so route changes can swap gated components
without a refetch or fallback flash.

The pricing table and checkout button send the customer to a secure payment
provider page to pay. The customer portal is hosted by Billow. The disclosure
stays available to assistive technology when the compact button form is used.
Create checkout and portal sessions only from a customer click. Their provider
URLs are short-lived secrets and should be used immediately for navigation.
The page origin must be listed in the AuthOwl environment's allowed origins,
and production origins must use HTTPS, or the request returns
`BILLING_ORIGIN_REQUIRED`. When using a standalone `CheckoutButton`, keep
`useCheckoutReturn()` or a `PricingTable` mounted on the return page so the SDK
can confirm and display the resulting subscription state.

`useCheckoutReturn()` confirms subscription checkouts only. A Pack return is
confirmed by your server calling `getPackPurchase`, described under
[One-time Packs](#one-time-packs).

## Next server

`requireFeature` is the enforcement gate for a route handler. It distinguishes
an unauthenticated request, a subject that has not checked out, and a subject
whose plan lacks the feature. An outage is rethrown for the handler to manage.

```ts test="next-require"
import { isAuthorizationError } from '@authowl/next/server';
import {
  FeatureDeniedError,
  requireFeature,
} from '@authowl/billing/server';

export async function GET() {
  try {
    const check = await requireFeature({ feature: 'reports' });
    return Response.json(check);
  } catch (error) {
    if (isAuthorizationError(error) && error.reason === 'unauthenticated') {
      return new Response('Authentication required', { status: 401 });
    }
    if (error instanceof FeatureDeniedError) {
      if (error.denial === 'no_customer') {
        return Response.json({ destination: 'checkout' }, { status: 403 });
      }
      if (error.denial === 'not_granted') {
        return Response.json({ destination: 'upgrade' }, { status: 403 });
      }
      return new Response('Feature unavailable', { status: 403 });
    }
    throw error;
  }
}
```

`hasFeature` is the fail closed form for a server component.

```tsx test="next-has"
import { hasFeature } from '@authowl/billing/server';

export default async function ReportsLink() {
  const allowed = await hasFeature({ feature: 'reports' });
  return allowed ? <a href="/reports">Reports</a> : null;
}
```

The server entry needs `@authowl/next` and `next`. Its secret key comes from
`AUTHOWL_SECRET_KEY` or the `secretKey` option, never from a key passed to
`initAuth`. For organization billed projects, select an active organization
before checking a feature. Without one, `hasFeature` returns false and
`requireFeature` denies with `no_organization`.
Never set `fetchCache` to `force-cache` on a segment that enforces features.

## Other Node servers

Use `checkFeature` with an explicit subject, or call the Admin API endpoint
`POST /api/v1/billing/check` directly from another server framework.

```ts test="check-feature"
import { checkFeature } from '@authowl/billing/server';

export async function canUseReports(userId: string): Promise<boolean> {
  const check = await checkFeature({ feature: 'reports', userId }, {
    secretKey: process.env.AUTHOWL_SECRET_KEY!,
    apiUrl: process.env.AUTHOWL_API_URL!,
  });
  return check.allowed;
}
```

Keys used by server checks need the `billing:read` scope. Keys created before
that scope existed do not have it. A key's scopes cannot be edited, so create a
new secret key with `billing:read`.

## One-time Packs

A Pack is a one-time purchase with a name, a number of credits in a unit your
application defines, and one price per currency. AuthOwl takes the payment and
records the purchase. It holds no balance for the credits: your application
grants them after it verifies the purchase. Packs are separate from the pricing
catalog. `billing.products()` and `PricingTable` never list them.

Every change to a Pack's name, credits or prices publishes a new version. A
purchase names the version the buyer saw and is refused once a newer version is
current, so a buyer never pays terms they did not see.

### List Packs in the browser

`billing.packs()` reads the public list: the current version of every listed
Pack on sale. It needs no session. With `currency`, the result holds only the
Packs priced in that currency, each with that single price. The client keeps
the list for 60 seconds and shares one request between concurrent calls, and
the response itself may be cached for another 60 seconds, so the list can be
up to about 120 seconds old. A list that is a little old is safe: a purchase of
a replaced version is refused, never sold on new terms.

```ts test="packs-client"
import { createAuthOwlClient, resolveConfig } from '@authowl/core';
import { createBillingClient } from '@authowl/billing';
import type { Pack } from '@authowl/billing';

const billing = createBillingClient(createAuthOwlClient(resolveConfig({
  publishableKey: process.env.AUTHOWL_PUBLISHABLE_KEY!,
  apiUrl: process.env.AUTHOWL_API_URL!,
})));

export async function packsInPounds(): Promise<readonly Pack[]> {
  const list = await billing.packs({ currency: 'EGP' });
  if (list.status === 'not_connected') return [];
  return list.packs;
}

export function priceLabel(pack: Pack): string {
  const price = pack.prices[0]!;
  const amount = price.total / 10 ** price.exponent;
  return `${pack.name}: ${amount.toFixed(price.exponent)} ${price.currency}`;
}
```

In React, `usePacks` returns `packs`, `status`, `error` and `refresh`. The
status is `loading`, `ready`, `empty`, `not_connected` or `error`. Every
`usePacks` on a page reads the one list the client holds, so a refresh in one
component updates them all. `refresh()` rejects when the read fails, as
`usePricing().refresh()` does, and `error` then carries the same failure.
A malformed `currency`, such as `'egp'`, is a coding error: the hook shows
`error` without making a request, and `refresh()` does not clear it.
There is no Pack component and no browser purchase call: the buy button posts
to your own server, which creates the purchase.

```tsx test="packs-react"
import { usePacks } from '@authowl/billing/react/commerce';

export function TopUpOptions({ onChoose }: { onChoose(sku: string, version: number): void }) {
  const { packs, status, error, refresh } = usePacks({ currency: 'EGP' });

  if (status === 'loading') return <p>Loading</p>;
  if (status === 'error') {
    return (
      <p>
        Top-ups are unavailable{error?.requestId ? ` (${error.requestId})` : ''}.
        <button type="button" onClick={() => void refresh().catch(() => undefined)}>
          Try again
        </button>
      </p>
    );
  }
  if (status !== 'ready') return <p>No top-ups are on sale.</p>;

  return (
    <ul>
      {packs.map((pack) => (
        <li key={pack.sku}>
          <button type="button" onClick={() => onChoose(pack.sku, pack.version)}>
            {pack.name}: {pack.credits} credits
          </button>
        </li>
      ))}
    </ul>
  );
}
```

### Purchase a Pack from your server

Purchases are created only from your server, with a secret key that has the
`billing:write` scope. That scope is not part of a new key's default scopes:
choose it when you create the key. `listPacks` and `getPackPurchase` need
`billing:read`.

`createPackPurchase` names the acting user. AuthOwl itself checks that this
user belongs to the organization and holds the `billing:manage` or
`organization:update` permission. You never send an amount, tax or credits:
AuthOwl takes them from the Pack version. In an organization billed
environment `organizationId` is required. In a user billed environment leave it
out.

`returnUrl` is where the buyer lands after the hosted payment page. It must be
an absolute HTTPS URL on one of the environment's allowed origins, with no
query and no fragment. HTTP is accepted only for a loopback address in a
development environment. Put your own reference in the path. Nothing in the
redirect is evidence of payment.

```ts test="packs-server"
import {
  BillingUnavailableError,
  PackPurchaseError,
  createPackPurchase,
  getPackPurchase,
  listPacks,
} from '@authowl/billing/server';
import type { Pack } from '@authowl/billing/server';

type TopUp = Readonly<{
  id: string;
  environmentId: string;
  organizationId: string;
  userId: string;
  sku: string;
  version: number;
  currency: string;
  total: number;
}>;

// Includes Packs hidden from the public list, such as a test Pack.
export async function everyPack(): Promise<readonly Pack[]> {
  return listPacks({ currency: 'EGP', includeUnlisted: true });
}

export async function startTopUp(topUp: TopUp) {
  try {
    const purchase = await createPackPurchase({
      organizationId: topUp.organizationId,
      userId: topUp.userId,
      sku: topUp.sku,
      version: topUp.version,
      currency: topUp.currency,
      returnUrl: `https://app.example.com/wallet/top-ups/${topUp.id}`,
      // One key per top-up. A retry with the same key returns the same purchase.
      idempotencyKey: `top-up-${topUp.id}`,
    });
    if (purchase.status === 'failed') {
      return { state: 'failed', reason: purchase.failureCode } as const;
    }
    // Store purchase.id and purchase.chargeId with the top-up before redirecting.
    return {
      state: 'started',
      purchaseId: purchase.id,
      chargeId: purchase.chargeId,
      checkoutUrl: purchase.checkoutUrl,
    } as const;
  } catch (error) {
    if (error instanceof PackPurchaseError) {
      if (error.code === 'PURCHASE_IN_PROGRESS') {
        return { state: 'retry', afterSeconds: error.retryAfterSeconds ?? 2 } as const;
      }
      if (error.code === 'PACK_VERSION_STALE'
        || error.code === 'PACK_NOT_FOUND'
        || error.code === 'PACK_ARCHIVED'
        || error.code === 'PACK_CURRENCY_UNAVAILABLE') {
        return { state: 'list_again' } as const;
      }
      return { state: 'refused', code: error.code, requestId: error.requestId } as const;
    }
    if (error instanceof BillingUnavailableError) {
      return { state: 'retry', afterSeconds: error.retryAfterSeconds ?? 3 } as const;
    }
    throw error;
  }
}

export async function confirmTopUp(topUp: TopUp, purchaseId: string) {
  const purchase = await getPackPurchase(purchaseId);
  // This environment has no such purchase. Stop polling, and check the id and the key.
  if (!purchase) return { state: 'missing' } as const;
  // These failures are final. Stop polling. Any other one can still be paid.
  if (purchase.failureCode === 'terms_mismatch'
    || purchase.failureCode === 'checkout_refused'
    || purchase.failureCode === 'customer_erased') {
    return { state: 'failed', reason: purchase.failureCode } as const;
  }
  // Anything else that is not succeeded can still change, so poll again later.
  // A succeeded purchase with no chargeId cannot be granted.
  if (purchase.status !== 'succeeded' || purchase.chargeId === null) {
    return { state: 'pending' } as const;
  }
  const matches = purchase.environmentId === topUp.environmentId
    && purchase.organizationId === topUp.organizationId
    && purchase.pack.sku === topUp.sku
    && purchase.pack.version === topUp.version
    && purchase.price.currency === topUp.currency
    && purchase.price.total === topUp.total;
  // Paid, but not what you recorded. Do not grant. This is final, so stop polling.
  if (!matches) return { state: 'mismatch' } as const;
  // Grant once per grantKey, in your own store.
  return {
    state: 'grant',
    grantKey: `${purchase.environmentId}:${purchase.chargeId}`,
    credits: purchase.pack.credits,
  } as const;
}
```

`createPackPurchase` returns the purchase. Its `status` is `creating`, `open`,
`succeeded` or `failed`:

- `open` carries a `checkoutUrl` while the hosted page can take payment. Send
  the buyer there. `checkoutUrl` is null once the page can no longer take
  payment.
- `failed` carries a `failureCode`. A create can answer `failed` at once when
  the payment layer refuses the checkout. The key stays bound to that purchase,
  so start a new purchase with a new key.
- `succeeded` carries `settledAt`, which is set once and never changes.

Retry a `BillingUnavailableError` and a `PURCHASE_IN_PROGRESS` refusal with the
same `idempotencyKey` after `retryAfterSeconds`. No second charge is made. A
purchase is one checkout: after `failed`, or after its page has closed, start a
new purchase with a new key.

After `PACK_VERSION_STALE`, take the current terms from `listPacks` on your
server, which is never cached, and show them to the buyer before starting a new
purchase. `billing.packs()` and `usePacks().refresh()` can still return the
older list for up to about 120 seconds: 60 in the client and another 60 while
the response itself is cached.

`PackPurchaseError` carries `code`, `status`, `retryAfterSeconds` and
`requestId`:

| Code | Status | Meaning |
| --- | --- | --- |
| `PACK_NOT_FOUND` | 404 | Unknown SKU, or a version that was never published. |
| `PACK_VERSION_STALE` | 409 | A newer version is current. List again and reconfirm with the buyer. |
| `PACK_ARCHIVED` | 409 | The Pack is withdrawn from sale. |
| `PACK_CURRENCY_UNAVAILABLE` | 409 | The current version has no price in that currency. |
| `IDEMPOTENCY_KEY_REUSED` | 409 | The key was already used with a different purchase. |
| `PURCHASE_IN_PROGRESS` | 409 | Another request is still opening this purchase. Retry with the same key. |
| `BILLING_PERMISSION_REQUIRED` | 403 | The user is not a member of the organization or lacks billing authority. |
| `BILLING_NOT_CONNECTED` | 409 | The environment has no active billing connection. |
| `BILLING_CUSTOMER_ERASED` | 409 | The billing customer was erased. |
| `NOT_FOUND` | 404 | The organization or user does not exist in this environment. |

A network failure, a 429 and a 5xx throw `BillingUnavailableError`, whose
`retryAfterSeconds` is the server's retry delay or null. A 400, a 401 and a
missing scope throw `TypeError`, as the feature checks do.

### Confirm a Pack purchase

`getPackPurchase` returns the purchase after AuthOwl refreshes its payment
state, or null when this environment has no such purchase. Call it from your
server when the buyer lands on `returnUrl`, and poll it while the purchase is
`creating` or `open`.

Grant only when `status` is `succeeded` and `environmentId`, `organizationId`,
`pack.sku`, `pack.version`, `price.currency` and `price.total` all equal what
you recorded when you started the purchase. Key the grant on `environmentId`
and `chargeId` so one charge grants once. A `failed` purchase with the
`payment_failed` code can still become `succeeded` when a late settlement
arrives, so treat it as final only once you stop polling. Do the same with a
code you do not know. `terms_mismatch`, `checkout_refused` and `customer_erased`
are final.

## Decisions and freshness

For metered features, `has()` is only a hint from the last snapshot. `check()`
and the server helpers ask for a live decision.

A subject gets a billing customer after it checks out. Before that, checks use
the reason `no_customer`. This is different from `not_granted`, which means the
customer's plan does not include the feature. Client checks expose `reason` and
server enforcement exposes `FeatureDeniedError.denial`, so applications can
choose checkout or upgrade behavior. AuthOwl can add a reason later, and your
application receives it as text: decide on `allowed`, and keep a default branch
for a reason you do not know. The same holds for a purchase's `failureCode`,
where `status` decides.

A change to what a plan includes reaches signed in users within about an hour
and can take up to a day in a very large environment. Boolean checks share that
lag. Metered checks are live.

## License

MIT
