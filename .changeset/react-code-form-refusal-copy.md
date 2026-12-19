---
"@authowl/react": patch
---

A code form no longer says the code is wrong when the server refused the request for another reason (AO-421). Before, `<PhoneOTP>`, the email OTP code step (`<SignIn>`, `<EmailOtpForm>`, passwordless sign-up), the email verification code (`<VerificationPending>`) and `<MFAEnrollment>` showed "That code is invalid or expired." for every refusal the server gave without copy of its own. A 401 for a refused session delivery, which comes after the server has already spent the code, read as a wrong code. Over HTTP/2 the same 401 showed the server's bare "Unauthorized" instead, in English in both languages, on these forms and on `<MFAChallenge>`.

- The server's own code refusals keep their copy: an invalid or expired code (`INVALID_PHONE_OTP`, `INVALID_OTP`, `OTP_EXPIRED`, `INVALID_CODE`) still says so, including the 401 a wrong authenticator code gets.
- Any other refusal on the phone, email OTP and email verification forms now says "We could not complete this request. Try again, or choose “{action}” to get a new code." It names the form's own control: "Use a different phone number", "Use a different email" or "Send a new code". The copy is in English and Arabic.
- `<MFAEnrollment>` and `<MFAChallenge>` show "We could not complete this request. Please try again.": an authenticator app shows the next code by itself.
- On a code form, a 401 shows the catalog copy for its error code, or else the form's generic line; never the server's own message.
- A refusal is still shown as the server gave it, with no session re-check.
