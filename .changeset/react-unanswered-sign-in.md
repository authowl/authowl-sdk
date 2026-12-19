---
"@authowl/react": patch
---

When a sign-in verify gets no answer in time, the form says so, asks the server whether the user is signed in, and continues as a successful sign-in when they are, instead of saying the code was invalid (AO-316). Otherwise it says the user is not signed in and offers a retry and, on a code form, a new code. The re-check runs only on a page that held no session before the attempt. Covers phone OTP (code and hosted), email OTP (sign-in and passwordless sign-up), password and username, passkey, the sign-in second-factor challenge, email sign-up, and the sign-up email verification code.
