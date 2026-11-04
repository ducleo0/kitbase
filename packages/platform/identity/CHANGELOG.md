# Identity contract changes

## 1.2.0 · C06-S03

- Add public `identity.resolve_members` query returning workspace-scoped member identifiers and active status under the existing member-view permission.

## 1.1.0 · C04-S06

- Add external subscriber `identity.send_invitation_email` for `identity.member_invited` and `identity.invitation_resent`; unordered, with the external retry policy.
- Deliver through the platform worker using current tenant data, stable Message-ID and processed_event deduplication. Stale invitation events use the existing skipped_stale outcome.
- Remove emailFailed from invitation command HTTP responses; SMTP failures are handled by background retry and safe job_failure records.
