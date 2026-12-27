---
"@authowl/core": patch
---

The typed Admin client keeps working when AuthOwl adds to its answers. A field that this version does not know is left out of the result, and a webhook event type it does not know is returned as text. Before, both failed as `invalid_response`, also when the server had done what was asked. A missing field, or a known one with a wrong value, still fails.
