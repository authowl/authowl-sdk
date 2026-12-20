---
"@authowl/core": patch
---

A browser that comes to keep cookies while it holds a bound bearer session is no longer locked out (AO-436).

When a browser on the bearer transport (Safari 18.5 to 26.1) takes an update that keeps cross-site cookies, its next sign-in lives in the cookie jar. That sign-in used to carry the old token and its proof, so the server bound the new session to the old key; the SDK then dropped the token, and every later request, the next sign-in and sign-out included, was answered 401 until the session expired.

- The request a sign-in door sends to mint the session (sign-in, sign-up, email-OTP and phone-OTP sign-in, the email verify, the passkey verify and the redirect exchange) carries neither the old token nor its proof once the probe says cookies work. It still declares the transport, so its answer says whether a session was minted.
- Only that request's answer settles the change. A token, or a second-factor ticket, completes the cookie transport, and the old token is then revoked through `/session/abandon` without touching the jar. Any other answer keeps the old session. A token on some later answer no longer completes it.
- On the cookie transport, a session read or a sign-out answered 401 while no token is held clears the session cookies through `/session/abandon` and ends the local session.

The AuthOwl server change for AO-436 is the other half: it lets a browser already holding such a cookie sign in and sign out directly, and binds a new session only through a ceremony on its own request.
