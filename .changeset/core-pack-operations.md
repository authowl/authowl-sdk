---
"@authowl/core": minor
---

Add the one-time Pack operations to the Admin client: `listBillingPacks`, `createBillingPackPurchase` with its required `Idempotency-Key` header, and `getBillingPackPurchase`. `AuthOwlAdminApiError` gains `retryAfterSeconds`, the `Retry-After` header in whole seconds or null. An `Idempotency-Key` is now checked against the pattern its operation declares: a Pack purchase key is visible ASCII with no space, and a messaging key keeps its rule.
