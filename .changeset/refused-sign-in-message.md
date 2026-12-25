---
'@authowl/react': patch
---

A company or social sign-in that comes back refused now says so on every
`<SignIn />` and `<SignUp />`. On a page with no social provider the reason was
dropped and the form showed nothing. A company sign-in refused before it leaves
for the provider now also returns to your page. A reason the SDK has a text for, such as
missing consent, is named in English and Arabic; any other shows the general
message.
