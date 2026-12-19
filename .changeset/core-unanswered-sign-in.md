---
"@authowl/core": minor
---

A sign-in request the client stopped waiting for is no longer reported as a refusal (AO-316). The transport failures every action reports with `status: 0` (`REQUEST_TIMEOUT`, `FETCH_ERROR`, `REQUEST_ABORTED`, `INVALID_RESPONSE`, `RESPONSE_TOO_LARGE`) now have their own English and Arabic copy in `resolveServerError`, instead of falling through to the caller's fallback, which on a verify form read "That code is invalid or expired." New: `isOutcomeUnknown(error)` says whether a failed action's outcome is unknown, and `client.recoverSignIn({ previousSessionId })` asks the server whether an abandoned sign-in signed the user in, finishing it exactly as a success would when it did. The catalogs gain `signIn.timeout.*` copy for that re-check.
