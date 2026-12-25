---
'@authowl/core': minor
'@authowl/react': minor
---

A new user can sign up with a provider or company button on a project with a
published privacy notice. `<SignIn/>` and `<SocialButtons/>` show the notices on
one line beside the buttons, and the sign-in tells the server which versions
were shown. Before, such a user was refused after the trip to the provider.

If you build your own buttons, pass `privacyEvidence` to `signIn.social` and
`signIn.sso` with the notices your page showed. A SAML connection does not use
it yet: a new user there is still refused.
