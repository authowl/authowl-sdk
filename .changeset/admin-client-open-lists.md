---
"@authowl/core": patch
---

The typed Admin client returns a value it does not know as text in more lists: the provider, country and error codes of an import, the format of an export, the channels and purpose of a message, and the source of a role. Before, a new one made it refuse the whole answer. Statuses stay strict.
