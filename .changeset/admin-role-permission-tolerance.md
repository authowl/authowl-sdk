---
"@authowl/core": patch
"authowl": patch
---

Admin API role responses may include billing:manage. Role responses can include organization permission ids newer than the installed types, and callers must not switch exhaustively over permissions. Unknown well-formed ids are now accepted instead of failing validation.
