---
"@authowl/core": minor
"@authowl/react": minor
---

Users can verify their email with a typed code wherever an unverified email stops them (AO-472, AO-522).

- `<UserProfile />` marks an unverified email and verifies it in its row, also where changing the email is off. `<PasskeyManager />` and the passkey offer after sign-up show the same step in place of the button the server would refuse, and the button comes back without a reload. The offer after sign-up can always be skipped, and the offer after sign-in waits until the email is verified. A user with no email, such as a phone user, sees no change.
- A sign-up that requires verification now signs the user in once the code is accepted. `<SignIn />` opens the same step when the email and password were right but the email is not verified. A sign-in by username keeps its message, because a username does not say which address to verify.
- In those two places the password the user just typed goes with the code, in the request body only. `VerifyEmailOtpOptions` has it as the optional `password`; a server that does not support it ignores it. If the password is refused in the sign-in that follows, the user is told that the email is verified and to reset the password; `<SignUp />` has a new optional `resetPasswordUrl`, like the one on `<SignIn />`, that adds the button for it. After any other failure the error stays and a button tries the sign-in again, without asking for another code.
- After an accepted code the confirmation is announced and takes focus when nothing else has it. The forms forget the typed password as soon as the code flow no longer needs it.
- `<SignIn />` no longer stays on a loading card when the check for required two-factor enrolment fails: the form comes back.
- After a link that failed, `<VerifyEmail />` sends a code instead of another link. Its `callbackURL` prop is deprecated and no longer used.
- A code that ran out of attempts asks for a new code. A code is mailed only when the user presses the button.
- The refusal `EMAIL_VERIFICATION_REQUIRED` has its own text, and all new texts are in English and Arabic. The catalog keys `verifyEmail.resent`, `verifyEmail.resendSubmit` and `verifyEmail.error.resendFailed` are no longer used and stay until the next major.
