---
'@authowl/core': patch
'@authowl/react': patch
---

`@authowl/react` is about 3.3 kB (gzip) lighter on the first load. The texts of
the organization components and the privacy center now load with those
components. Nothing changes in how you use them, and `@authowl/core/i18n` still
holds every text. The new `@authowl/core/i18n/base`, `/organization` and
`/privacy` are internal to `@authowl/react`.

A sign-up refused because the person has not seen the app's privacy notice now
says so in English and Arabic, and a social or company sign-in stopped by the
rate limit says to try again shortly.
