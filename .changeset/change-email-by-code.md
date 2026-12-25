---
"@authowl/core": minor
"@authowl/react": minor
---

Users can change their email, or add a first one, with typed codes (AO-522, AO-510).

- `<UserProfile />` changes a verified email with a code from the current address and then one from the new address. A user with no email, such as a phone user, adds one with only the code from the new address. The profile shows the new address without a reload, and the user is signed out on their other devices.
- The form shows where the public config says `userModel.emailChangeByCode`. A server that does not say so keeps the change by emailed links, and an unverified email keeps the step that verifies it.
- New on `client.account`: `sendCurrentEmailCode()`, `requestEmailChange({ newEmail, otp })` and `confirmEmailChange({ newEmail, otp })`. They are new required members of `AccountClient`, so a typed test double of it needs them. `ProjectCapabilities` has `emailChangeByCode`.
- `requestEmailChange` answers alike for an address that another account uses, and mails it nothing. A custom form should say so instead of promising a mail.
- The refusals `EMAIL_MANAGED_BY_COMPANY`, `EMAIL_CHANGE_PROOF_REQUIRED` and `EMAIL_IS_THE_SAME` have a text in the form. The texts of the form are in English and Arabic, and load with it. For a form of your own they are in `@authowl/core/i18n/email-change`; `serverErrorMessage` does not have them.
- The change by emailed links in `<UserProfile />` also loads on demand now.
- A profile without an email now says "This account has no email address."
