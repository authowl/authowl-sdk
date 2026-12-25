---
'@authowl/core': minor
'@authowl/react': minor
'@authowl/react-native': minor
---

A sign-out that fails says so. `signOut()` keeps the session when the server
could not end it, so the user can try again; before, an app on the header
transport dropped its token and the session stayed live. When the server says
the session is already over, `signOut()` now succeeds.

`<SignOutButton />`, `<UserButton />` and the invitation screens stay on the page
and show a message in English and Arabic. `onSignedOut` and `redirectTo` run only
after a success. In React Native, `useAuth().signOut()` now returns the result
with its `error`.
