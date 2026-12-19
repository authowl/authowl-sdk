---
"@authowl/react-native": patch
---

`<EmailOtpForm>`, `<SignIn>`, `<SignUp>` and `<SocialButtons>` no longer call a request that got no answer an invalid code or a failure (AO-316). They ask the server whether the user is signed in and continue as a success (`onSignedIn`, or `onSignedUp` with `sessionCreated: true`) only when the session belongs to the email submitted; `<SocialButtons>` submits no account, so only the store's state vouches for it. Otherwise they say the user is not signed in, and the code form names "Use a different email" as the way to a new code.

The re-check runs only when the session store had settled with no session when the user submitted. The provider does not subscribe to the store: an app that never calls `useSession()` or `useAuth()` never settles it, so its screens keep the transport copy and never re-check.
