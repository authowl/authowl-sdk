---
"@authowl/react-native": patch
---

`<EmailOtpForm>`, `<SignIn>`, `<SignUp>` and `<SocialButtons>` no longer call a request that got no answer in time an invalid code or a failure (AO-316). On a screen that held no session, they ask the server whether the user is signed in and continue as a success when they are (`onSignedIn`, or `onSignedUp` with `sessionCreated: true`); otherwise they say the user is not signed in, and the code form offers a new code.
