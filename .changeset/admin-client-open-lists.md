---
"@authowl/core": patch
---

The typed Admin client returns an import provider, an import country or an import error code that it does not know as text. Before, a new one made it refuse the whole answer. Statuses stay strict.
