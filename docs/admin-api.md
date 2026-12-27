# AuthOwl Admin API SDK

`@authowl/core/server` is the typed server client for AuthOwl's `/api/v1`
Admin API. Its operation inputs and results are generated from the versioned
OpenAPI document checked into this repository.

## Create a client

```ts
import { createAdminClient } from '@authowl/core/server';

const authowl = createAdminClient({
  secretKey: process.env.AUTHOWL_SECRET_KEY!,
  apiUrl: process.env.AUTHOWL_API_URL!,
});
```

`apiUrl` can be the deployment origin, such as `https://auth.example.com`, or
the same URL ending in `/api/v1`. HTTP is accepted only for localhost. The
client refuses to run in a browser and never derives project identity from the
key text. AuthOwl verifies the key and applies its project scope on the server.

## Call operations

Generated calls use three explicit input sections:

- `path` for path parameters
- `query` for query parameters
- `body` for JSON request bodies

```ts
const created = await authowl.createUser({
  body: { email: 'mona@example.com', name: 'Mona' },
});

const users = await authowl.listUsers({
  query: { limit: 25, query: 'mona' },
});

await authowl.revokeUserSessions({
  path: { userId: created.id },
});

const metadata = await authowl.updateUserMetadata({
  path: { userId: created.id },
  body: {
    expected_version: created.metadata_version,
    public_metadata: { locale: 'ar' },
    private_metadata: { billingTier: 'pro' },
  },
});

await authowl.updateSessionMetadata({
  path: { sessionId: 'session-id' },
  body: { expected_version: 0, metadata: { checkout: 'review' } },
});

const message = await authowl.sendMessage({
  header: { 'Idempotency-Key': `order-${order.id}-shipped` },
  body: {
    to: customer.phone,
    channel: 'auto',
    template: 'order_shipped',
    locale: 'ar',
    variables: { orderNumber: order.number },
    customerReference: order.id,
  },
});
```

The client currently includes operations for:

- users, user metadata, sessions, and session metadata
- organizations, members (the list, or one member), and custom roles
- invitations
- audit events and overview statistics
- webhook endpoints, secret rotation, pause/resume, and test delivery
- webhook delivery inspection, and replay of one delivery or of a time window
- transactional SMS and WhatsApp send, status, and privacy-safe history
- billing feature checks, and one-time Packs: the Pack list, purchase creation
  and purchase lookup
- transactional email: send or schedule, read, and cancel a schedule

Organization role responses may carry permission ids introduced after the
installed SDK types were generated. Callers must not switch exhaustively over
role permissions. The same holds for webhook event types, on an endpoint and on a
delivery, for the provider, the country and the error codes of an import, for the
format of an export, for the channels and the purpose of a message, for the
source of a role, for the reason and the source of a billing check, and for the
`failureCode` of a Pack purchase.

Messaging methods are server-only because they require a scoped `sk_*` key.
Create a dedicated key whose only scope is `messages:send` for sending. Every
send requires an idempotency key; reusing it with the same body returns the
original delivery, while reusing it with different content is rejected. The
provider, managed-versus-BYOK credentials, routing, and failover policy stay in
the AuthOwl dashboard, so application code does not change when providers do.
See the [AuthOwl Akedly integration guide](https://authowl.dev/docs/integrations/akedly)
for Shield and Utilities pipeline setup, recipient eligibility, template
approval, and the current production activation gate.

Pack purchases are created with `createBillingPackPurchase`, which needs a key
with the `billing:write` scope and an idempotency key of 1 to 255 visible ASCII
characters. The client refuses any other key before it sends a request.
Reusing the key with the same body returns the same purchase, and
reusing it with a different body is rejected with `IDEMPOTENCY_KEY_REUSED`. The
amount, tax and credits come from the Pack version and are never part of the
request. `listBillingPacks` and `getBillingPackPurchase` need `billing:read`.

```ts
const packs = await authowl.listBillingPacks({ query: { currency: 'EGP' } });

const purchase = await authowl.createBillingPackPurchase({
  header: { 'Idempotency-Key': `top-up-${topUp.id}` },
  body: {
    organizationId: topUp.organizationId,
    userId: topUp.userId,
    sku: 'growth',
    version: 3,
    currency: 'EGP',
    returnUrl: `https://app.example.com/wallet/top-ups/${topUp.id}`,
  },
});

const current = await authowl.getBillingPackPurchase({
  path: { purchaseId: purchase.id },
});
```

`@authowl/billing/server` wraps these three operations as `listPacks`,
`createPackPurchase` and `getPackPurchase`, with typed errors and a null result
for a purchase that does not exist. Prefer it in application code.

Email is sent with `sendEmail`, which needs a dedicated key whose scopes are
only `emails:send`, or `emails:send` and `emails:read`, and an idempotency key
of 1 to 255 visible ASCII characters. Retry every 5xx, 429, network failure and
`EMAIL_SEND_IN_PROGRESS` with the same key and body, within 24 hours of the
key's first attempt: for those 24 hours the same key and body return the same
email, and after them the key can start a new send. A send problem with
`unconfirmed: true` cannot vouch that no email was sent under the key in its
current 24 hours: keep the same key and body. The member is otherwise absent,
never false, and a missing flag does not prove that nothing was sent. An
`EMAIL_SEND_UNCONFIRMED` answer means the time to confirm the send under this
key has passed: look for the email in Email Activity before you send it under a
new key. A 200 is an accepted email and a 202 a scheduled one. `getEmail` needs `emails:read`, and
`cancelScheduledEmail` needs `emails:send`. A 429 carries `X-RateLimit-*`
headers only when the key's own Admin API bucket refused it; wait for
`retryAfterSeconds` on every 429.

```ts
const email = createAdminClient({
  secretKey: process.env.AUTHOWL_EMAIL_SECRET_KEY!,
  apiUrl: process.env.AUTHOWL_API_URL!,
});

const sent = await email.sendEmail({
  header: { 'Idempotency-Key': `receipt-${order.id}` },
  body: {
    from: 'Acme <receipts@acme.example>',
    to: order.email,
    subject: `Your receipt for order ${order.id}`,
    text: `Thanks for your order of ${order.total}.`,
  },
});

const current = await email.getEmail({ path: { emailId: sent.id } });
```

`@authowl/email/server` wraps these three operations as `sendEmail`,
`getEmail` and `cancelScheduledEmail`, with typed errors, a null result for an
email that does not exist, and no dependency on Next.js. Prefer it in
application code. Its errors follow one rule:

The retry rule: after any `EmailUnavailableError`, or any error with
`unconfirmed: true`, for a key, no later refusal proves nothing was sent.
`EmailUnavailableError` has no `unconfirmed` field, because the class itself
means the email may be sent. A false `unconfirmed` is not proof that nothing was
sent either: the flag speaks only for the key's current 24 hours. Keep the same
key and the same input. Use a new key only when that key cannot finish the send:
after `EMAIL_SEND_UNCONFIRMED`, or after a refusal that makes you change the
email, since the same key answers a changed email with `IDEMPOTENCY_KEY_REUSED`.
If the key has had an `EmailUnavailableError` or any error with `unconfirmed:
true`, first confirm in Email Activity that the email was not sent, and only
then use a new key.

The named methods are also available through the typed dispatcher when an
operation ID is selected dynamically:

```ts
await authowl.request('getUser', { path: { userId: 'user_123' } });
```

## Handle errors

RFC 9457 problem responses become `AuthOwlAdminApiError`. Use the stable
`code` for application behavior and keep the request ID for support and
observability. `retryAfterSeconds` is the `Retry-After` header in whole
seconds, from 1 to 86400, or null when the server sent none or sent an HTTP
date.

```ts
import { AuthOwlAdminApiError, AuthOwlAdminNetworkError } from '@authowl/core/server';

try {
  await authowl.createUser({ body: { email: 'mona@example.com' } });
} catch (error) {
  if (error instanceof AuthOwlAdminApiError) {
    if (error.status === 429) {
      console.warn('Rate limited', {
        retryAfterSeconds: error.retryAfterSeconds,
        requestId: error.requestId,
      });
    }
    if (error.code === 'MAU_LIMIT_REACHED') {
      // Ask the workspace owner to raise the project limit.
    }
  } else if (error instanceof AuthOwlAdminNetworkError) {
    // kind: aborted | timeout | network | response_too_large | invalid_response
    // Retry only according to your application's operation and idempotency policy.
  }
}
```

All Admin calls require HTTPS except exact loopback development, refuse
redirects, use a 10-second total deadline, cap responses at 1 MiB, require a
JSON media type for successful bodies, and validate successful payloads against
the generated OpenAPI response schema. A field that a newer server added is left
out of the result until you upgrade; a missing or wrong one is refused. Transport failures never retain the
request URL, authorization header, body, or underlying error text.

Missing and cross-project resources both return `NOT_FOUND`. This prevents
tenant discovery. A publishable key returns `SECRET_KEY_REQUIRED`, an invalid
secret returns `INVALID_SECRET_KEY`, and a valid key without the operation's
scope returns `INSUFFICIENT_SCOPE`.

Metadata writes use optimistic versions. On `VERSION_CONFLICT`, fetch the user
or session again and retry with its current `metadata_version`. Never place
private metadata in browser code or send it through the publishable-key client.

## Contract generation

To sync a new server contract deliberately:

```bash
node scripts/generate-admin-api.mjs --source ../authowl/openapi/v1.json
pnpm admin:generate:check
```

The generated-file check is part of the test and CI gates. Review the OpenAPI
snapshot and generated changes together. Do not edit generated files directly.

The package exports `ADMIN_API_SPEC_SHA256` so diagnostics can identify the
exact contract used to build a deployed SDK without exposing credentials.
