---
"@authowl/billing": minor
"@authowl/core": patch
---

A new reason from AuthOwl is no longer read as an outage. A feature check with a reason or source this version does not know, an entitlement list with such a status or source, and a purchase with a new `failureCode` are returned with that value as text. Before, `requireFeature`, `checkFeature` and the purchase calls threw `BillingUnavailableError`, and the React store went to its error state, although the answer was clear. What grants stays strict: `allowed`, and a list status of exactly `ok`.

The types of `reason`, `source`, `denial`, `failureCode` and the list's `status` now include other text, so give a `switch` over them a default branch. `EntitlementDenial` is a new exported type. Treat a `failureCode` you do not know as one that can still be paid: only `terms_mismatch`, `checkout_refused` and `customer_erased` are final.
