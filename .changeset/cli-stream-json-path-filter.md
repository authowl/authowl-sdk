---
"authowl": patch
---

`authowl import` reads JSON with `stream-json` 3.7.0, which clears GHSA-jj87-hc4r-jwfw. The advisory is about `FlexAssembler`, which the CLI does not use, and the filter the CLI does use already refused files nested more than 1024 levels deep. Import behavior and file formats are unchanged.
