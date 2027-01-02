---
'@authowl/react': patch
---

Every form field has its own id that says what it holds, such as `…-email` or
`…-password`, so browsers and password managers recognise it. Fields still have
no `name`, so a form submitted before the page's script runs sends nothing. The
human check of phone sign-in follows the theme the page shows.
