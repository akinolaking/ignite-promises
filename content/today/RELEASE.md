# Candidate release and verification checklist

## Battle Today
- Mobile: dashboard entry, seven-day Friday–Thursday window, three slides, original reflection expansion, contributor subscriptions and separately saved Journey snapshots.
- API/database: London publication clock, stable per-person allocations, 60% preference on eligible alternatives, shared weekly default, RLS for user saves/follows and contributor drafts. No future day is exposed.
- Cockpit: admin invitation/rights review/scheduling/revocation, role-limited contributor portal at /contributor and publication audit.
- The 84 original editorial cards are drafts. The verified portrait is linked in contributor-profile.json; upload to the approved asset host or use the official site URL only after confirming consent and usage rights. Invite the pastor using the supplied email privately. Do not commit it, and do not claim that a draft is her own writing.

## Free-tier Clerk staff security
Clerk sends the standard sign-in code. The backend checks the verified primary address, single active matching Clerk client session, email_code strategy, signed factor age and session creation time. These checks fail closed when details are absent. Staff with enrolled MFA still require MFA. Email sign-in is a first factor. A fresh sign-in is required after 60 minutes and for sensitive actions after five minutes.

Before enabling, configure private production `PROMISES_STAFF_EMAIL_SIGNIN=true` and `PROMISES_STAFF_ADMIN_EMAILS` as a JSON map of exact authorised Clerk user IDs to independently confirmed primary emails. The pinned admin opt-in does not extend to other roles. Other assigned roles need PROMISES_ASSIGNED_STAFF_EMAIL_SIGNIN=true as well. Use a separate test identity for previews. Do not change account-wide authentication requirements, grant a new admin role, or store a verification token in source code.

## Deployment
The production domain aliases are attached to ignite-promises-production. The separate ignite-promises-testing project has isolated identity/storage; do not apply preview SQL to production. Run the complete CI suite and the static Next build, apply the SQL migrations on the isolated database, verify role isolation / future dates / account erasure and real Clerk reverification, then complete native device tests. Review production migration and signing credential transfer before promotion. New Expo app owner promises-app, existing Android package and iOS bundle identifiers preserved.
