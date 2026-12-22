---
"@authowl/core": minor
---

Sync the Admin client with the AuthOwl API as of v0.1.289. New operation `getOrganizationMember` (`GET /organizations/{organizationId}/members/{userId}`) returns one member exactly as the member list does, or 404 when the user is not a member. Webhook event types gain `organization_membership.updated`, sent when a member's role changes. User create and update accept `email_verified: true` and `phone_verified: true` to vouch for a contact, and a write that changes an existing user's email to an unverified address answers `VERIFIED_EMAIL_REQUIRED`. Deleting an organization bound to an SSO connection answers `ORGANIZATION_SSO_BOUND`.
