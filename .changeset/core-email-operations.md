---
"@authowl/core": minor
---

Add the email operations to the Admin client: `sendEmail` with its required `Idempotency-Key` header (visible ASCII with no space), answering 200 for an accepted email and 202 for a scheduled one, `getEmail` and `cancelScheduledEmail`.
