---
"@authowl/core": patch
---

`RateLimitedError` and `InvalidKeyError` are deprecated (AO-419). The client never throws either one, so a `catch` that tests for them never runs. Both stay exported, so existing imports keep compiling.

- A rate-limited request resolves with an error, like every failed request. Branch on `error.status === 429`; `error.retryAfterSeconds` holds the wait when the server sent one.
- A publishable key that is missing, malformed or secret throws a plain `Error` when the client is created. A key the server refuses resolves with an error.
