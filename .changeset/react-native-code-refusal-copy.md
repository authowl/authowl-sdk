---
"@authowl/react-native": patch
---

`<EmailOtpForm>` no longer says the code is wrong when the server refused the request for another reason (AO-432). The server's own code refusals (`INVALID_OTP`, `OTP_EXPIRED`) keep their text. Any other refusal without text of its own in the catalog now says "We could not complete this request. Try again, or choose “Use a different email” to get a new code.", in English and Arabic. A sentence from the server is shown, as on the web, except on a 401. A code that ran out of guesses now says to request a new one, not to wait.

`useServerError()` takes optional parameters for the fallback text as a third argument.
