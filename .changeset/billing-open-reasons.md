---
"@authowl/billing": minor
"@authowl/core": patch
---

A new reason from AuthOwl is no longer read as an outage. A feature check with a reason or source this version does not know, and a purchase with a new `failureCode`, are returned with that value as text. Before, the check threw `BillingUnavailableError` although the answer was a clear no. `allowed` and `status` still decide and stay strict. The types of `reason`, `source`, `denial` and `failureCode` now include other text, so give a `switch` over them a default branch.
