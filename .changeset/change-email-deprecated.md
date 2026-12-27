---
"@authowl/core": patch
---

`account.changeEmail` is marked as deprecated. AuthOwl no longer changes an email by a link and answers 404. Use `sendCurrentEmailCode`, `requestEmailChange` and `confirmEmailChange`, as `<UserProfile />` does.
