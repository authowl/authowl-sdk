---
"@authowl/billing": minor
---

Add one-time Packs. The server entry gains `listPacks`, `createPackPurchase` and `getPackPurchase` with `PackPurchaseError`, and `BillingUnavailableError` now carries `retryAfterSeconds` and takes an optional second argument, `{ retryAfterSeconds, message }`. The browser client gains `billing.packs({ currency })` and `billing.getPacksSnapshot()`, and the commerce entry gains the `usePacks` hook for the public Pack list, which every mounted `usePacks` shares. `usePricing().products` entries are now frozen objects, matching their `Readonly` type. `useCheckoutReturn` stays subscription only: a Pack return is confirmed by your server calling `getPackPurchase`.
