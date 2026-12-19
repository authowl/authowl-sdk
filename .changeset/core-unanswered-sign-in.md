---
"@authowl/core": minor
---

A sign-in the client stopped waiting for is no longer reported as a refusal (AO-316).

- `resolveServerError` shows the caller's fallback only for a definite 4xx. A transport failure (`status: 0`) or a 5xx never judged the request, so it shows `common.error.tryAgain`, or its own copy for `REQUEST_TIMEOUT` and `FETCH_ERROR`. On a verify form the fallback is a refusal ("That code is invalid or expired."), which a timeout or a gateway 502 used to show.
- A request that mints a session (sign-in, sign-up, every sign-in and second-factor verify, the social ID-token exchange and the passkey verify) now waits 30 s before the client gives up; reads, and the redirect exchange, still wait 10 s. The server sets no overall bound: the phone verify route's own finite stages (a provider call bounded at 8 s and up to four 5 s pool acquires) add up to about 28 s, and a starved host took 12 s.
- New: `isOutcomeUnknown(error)` says whether a failed action's outcome is unknown.
- New: `client.checkSignIn(account?)` asks the server whether a sign-in whose answer never arrived signed the user in, and finishes it exactly as a success would when it did. It never rejects. A session for an account other than `account` resolves `'unknown'`. `checkSignIn` is a new required member of `AuthOwlClient`, so a typed test double of the client needs one.
- Internal, used by the drop-in forms: `createSignInAttempts()`, its types (`SignInAttempts`, `SignInAttempt`, `SignInSettlement`, `SignInCheckClient`) and the codes `SIGN_IN_NOT_COMPLETED` and `SIGN_IN_UNCONFIRMED` are exported only so `@authowl/react` and `@authowl/react-native` share one policy, and are not a public contract. The policy re-checks only when the session store had settled with no session and no failed read at submit, codes an unanswered request by the re-check's answer, and replaces a refusal the server gave only with a confirmed sign-in. Both codes have catalog copy.
