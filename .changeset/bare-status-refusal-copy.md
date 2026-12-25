---
"@authowl/core": patch
"@authowl/react": patch
"@authowl/react-native": patch
---

A form no longer shows the server's bare "Unauthorized", in English, over HTTP/2 (AO-431). A message that only repeats the HTTP status is not text for a user, and it was recognised only by the response's status text, which HTTP/2 does not have. It is now recognised by its words, so every form shows its own line, in English or Arabic, on both protocols. A message that says more than the status is still shown. The catalog key `emailOtp.error.invalidCode` is no longer used and stays until the next major.
