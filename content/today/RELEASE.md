# Candidate release and verification checklist

## Battle Today
- Mobile: dashboard entry, seven-day Friday–Thursday window, three slides, original reflection expansion, contributor subscriptions and separately saved Journey snapshots.
- API/database: London publication clock, stable per-person allocations, 60% preference on eligible alternatives, shared weekly default, RLS for user saves/follows and contributor drafts. No future day is exposed.
- Cockpit: admin invitation/rights review/scheduling/revocation, role-limited contributor portal at /contributor and publication audit.
- The 84 original editorial cards are drafts. The verified portrait is linked in contributor-profile.json; upload to the approved asset host or use the official site URL only after confirming consent and usage rights. Invite the pastor using the supplied email privately. Do not commit it, and do not claim that a draft is her own writing.

## Free-tier Clerk staff security
The user selected email-code reverification instead of buying Clerk Pro. Clerk production already supports email-code sign-in; its authenticator and passkey strategies require Pro. Keep the existing genuine two-factor verification as an accepted path. The optional free-tier policy accepts a recent Clerk-signed **first-factor** age for an active, verified, assigned staff account. This is deliberately not independent MFA; a valid first-factor token does not specify which first-factor strategy was used. The web UI explicitly requests the verified primary email-code strategy through Clerk, so no additional mail service or sender credential is needed. Existing role/assignment and server-side freshness checks remain (60 minutes read, 5 minutes sensitive writes). Email-only mode is off by default.

Before enabling, configure private production `PROMISES_STAFF_EMAIL_STEPUP=true` and `PROMISES_STAFF_ADMIN_EMAILS` as a JSON map of exact authorised Clerk user IDs to independently confirmed primary emails. Use a separate test identity for previews. Do not change account-wide authentication requirements, grant a new admin role, or store a verification token in source code.

## Deployment
The production domain aliases are attached to ignite-promises-production. The separate ignite-promises-testing project has isolated identity/storage; do not apply preview SQL to production. Run the complete CI suite and the static Next build, apply the SQL migrations on the isolated database, verify role isolation / future dates / account erasure and real Clerk reverification, then complete native device tests. Review production migration and signing credential transfer before promotion. New Expo app owner promises-app, existing Android package and iOS bundle identifiers preserved.
