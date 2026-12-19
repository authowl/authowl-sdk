---
"@authowl/react-native": patch
---

`<EmailOtpForm>` and `<SignIn>` no longer call a verify that got no answer in time an invalid code or a failed sign-in (AO-316). They ask the server whether the user is signed in and call `onSignedIn` when they are; otherwise they say the user is not signed in, and the code form offers a new code.
