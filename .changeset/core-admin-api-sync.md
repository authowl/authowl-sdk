---
"@authowl/core": minor
---

Sync the Admin client with the AuthOwl API as of v0.1.321.

- New operation `getOrganizationMember` returns one member exactly as the member list does, or 404 when the user is not a member. Read the member here after a membership webhook, because webhooks can arrive out of order.
- New operation `replayWebhookEvents` queues again the events an endpoint missed in a time window of up to 7 days. `resumeWebhookEndpoint` says how many held deliveries it will send and how many expired. `testWebhookEndpoint` accepts `new_key_only: true`, which signs the test with the current secret only.
- Webhook event types gain `organization_membership.updated`, sent when a member's role changes. `message.delivered` is gone from the types, because AuthOwl no longer sends it and refuses it on create and update. Code that names it stops compiling and can remove it.
- User create and update accept `email_verified: true` and `phone_verified: true` to vouch for a contact. A write that changes a user's email without the vouch answers `VERIFIED_EMAIL_REQUIRED`.
- New documented refusals: `ORGANIZATION_SSO_BOUND`, `ROLE_IS_BUILT_IN`, `ROLE_IS_PROJECT_MANAGED`, `WEBHOOK_SECRET_ROTATION_REQUIRED` and `WEBHOOK_REPLAY_UNAVAILABLE`.
- An import dry run reports how many phone numbers were read with the manifest's `phone_default_country`.
