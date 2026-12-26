---
"@authowl/core": patch
---

The types of `@authowl/core/native` need no other package. They took the passkey options from `@simplewebauthn/browser`, which no AuthOwl package installs, so a React Native or Expo project got an error or missing types.
