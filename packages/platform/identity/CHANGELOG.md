# Identity contract changes

## 1.3.0 · K01-S07

- Add public `identity.current_member` query (permission `identity.view_members`, strict empty input `{}`, output `{ id: uuid | null }`): the active `identity.member` id of the signed-in user in the current workspace; any other actor kind or a user without an active member gets `null`.

## 1.2.0 · C06-S03

- Add public `identity.resolve_members` query returning workspace-scoped member identifiers and active status under the existing member-view permission.

## 1.1.0 · C04-S06

- Add external subscriber `identity.send_invitation_email` for `identity.member_invited` and `identity.invitation_resent`; unordered, with the external retry policy.
- Deliver through the platform worker using current tenant data, stable Message-ID and processed_event deduplication. Stale invitation events use the existing skipped_stale outcome.
- Remove emailFailed from invitation command HTTP responses; SMTP failures are handled by background retry and safe job_failure records.
