---
"@authowl/react": patch
---

A sign-in or sign-up that gets no answer is no longer called an invalid code or a failure (AO-316). The form says it could not confirm the result, asks the server, and continues as a success only when this browser is now signed in to the account the user submitted. Otherwise it says the user is not signed in, and a code form names the control that gets a new code.

- The re-check runs only when the session store had settled with no session, and no failed read, when the user submitted. From any other state a session may predate the attempt, so the transport copy stands.
- The account compared: the email for email OTP (sign-in, `<EmailOtpForm>`, passwordless sign-up) and for `<SignUp>`; the email or the username for password sign-in; the phone number for phone OTP and the hosted phone flow; the email for the sign-in second-factor challenge after an email sign-in. Passkey, and the second-factor challenge after a username sign-in, submit no account, so only the store's state at submit vouches for them. A step-up challenge never re-checks.
- The email verification code (`<VerificationPending>`) never re-checks: verifying an email signs nobody in.
- A thrown action, a transport failure or a 5xx shows generic copy, never the form's refusal.
- The hosted phone flow keeps a session that lands after its confirmation window.
