# Promises staff operations

Cockpit serves internal staff. Console serves hosts and assigned ministers. Members manage their own reports and care requests in Prayer and follow-up. Access checks run on the API even when a page is opened directly.

## Prepare the environment

1. Use Node.js 22 or newer and a separate Neon database for each environment. Apply the SQL files as one schema owner in this order — `schema`, `live`, `production`, `journal`, `billing`, `live-audio`, `operations`, `partners`, `transport`, `privacy`. Each filename ends in `.sql`. The dedicated branch preview uses [the preview migration](../scripts/preview-db.mjs) with its own role and schema. Run the same sequence on a fresh test database before upgrading an existing deployment.
2. Follow [database setup](README.md) for the production `promises_runtime` login, pooled TLS connection and `DATABASE_URL`. The owner connection belongs only in migration tooling. The API establishes transaction-local database context. A pooled connection must lose that context when the transaction ends.
3. Configure matching Clerk publishable and secret keys and trusted HTTPS origins in `APP_ORIGIN`. Enable a second factor, enrol staff and verify the Clerk session reports a second-factor age. Cockpit and the ministry endpoints require a verified second factor within 60 minutes. An absent or stale claim returns `403 mfa_required`. Complete a new two-step sign-in.
4. Set `PROMISES_SUPER_ADMINS` on the server to the comma-separated Clerk user IDs of approved administrators. Use distinct accounts per role. No app action can assign a super administrator. Optional bootstrap settings are `PROMISES_REVIEWERS` for reviewer IDs and `PROMISES_MINISTERS` for a JSON array of objects with `id`, `name` and `ministry`. Bootstrap access lasts until the configuration is changed and redeployed. Use time-limited invitations for normal onboarding.
5. Set each provider credential in its intended Vercel environment. Cockpit can pause new music, Scripture and AI drafting requests. Its switches do not rotate secrets, grant licences or prove provider availability. Rotate credentials in the hosting vault, deploy and verify with a sample request before enabling the integration. Keep the previous credential valid until replacement verification succeeds. Never paste a key into a staff form.

## Assign and review access

In **Cockpit → Staff and ministers**, enter the verified Clerk ID, display name and role. Complete identity verification outside the application first. Ministers and safeguarding staff also require affiliation and safeguarding checks. The recorded attestations capture the administrator’s confirmation.

Tell the intended person where to sign in through your approved communication channel. There is no outbound invitation email. They must accept from their own account within 48 hours. An accepted assignment lasts 30 days. To change roles, revoke the previous assignment and issue a new invitation. Revocation applies on the next server request. Clear a shared device immediately by signing out.

| Role | Workspace | Permitted work |
| --- | --- | --- |
| Administrator | Cockpit | Manage access, review materials and Live reports, stop sessions, operate provider switches and view service health, aggregate usage and audit records |
| Prayer reviewer | Cockpit | Review explicitly submitted prayers, flag and resolve reports from other people |
| Technical support | Cockpit | Read service telemetry and open, claim or resolve assigned incidents |
| Safeguarding | Cockpit | Claim escalated or overdue requests and prompt a member to choose another minister |
| Minister | Console | Accept and answer assigned care requests, raise an alert and submit materials for review |

A minister sees the message only after accepting the request. Alerts show a random case reference, status and timing. They appear when a minister escalates or a request waits 24 hours. The staff member who takes an alert can send a fixed in-app prompt. The member chooses a different minister and supplies a new message with fresh consent. The replacement and removal of the previous message happen in one transaction. A member can withdraw a request at any time. Before planned offboarding, hand over active incidents and ask members with outstanding requests to select another minister.

## Monitor operations

- **Live now** excludes future and ended sessions. Attendance uses recent unblocked visits. The waiting count is separate. Browser audio connections reflect recent heartbeats. A configured external broadcast does not establish that audio is arriving. Confirm a rights, safety or abuse reason before ending a session.
- **Service health** shows a rolling 15-minute view of retained requests. The log displays the latest 60. On Vercel the API stores only a random request identifier, allowlisted endpoint and method, timestamp, status and elapsed milliseconds. Reads exclude records older than seven days. Writes prune expired records and periodically trim toward 10,000 rows. High traffic can shorten the visible window. Check the deployment logs for `telemetry.missing` if counts stop advancing. Use payment provider records for billing reconciliation.
- **Content and providers** counts first recorded consent separately from subsequent preference updates. These counts cannot measure Clerk accounts that never completed consent. Seven-day prayer sources and readings use saved entries only. Each displayed group requires at least five distinct accounts. Unsubmitted on-device inferences are invisible. Prayer report source labels describe what the client submitted.
- **Staff activity** lists the latest 80 actions. Incident opening, claims, resolution, invitations, handovers, reviews, provider changes and session stops produce audit events. Member notes and care messages stay outside the activity log. Open incidents are manually triaged. Set up external paging separately if required.

## Verify a deployment

Run these checks from the repository root.

```sh
npm ci
npm ci --prefix validation/native
node --test operations.test.mjs architecture.test.mjs validation/db-protection/preview.test.mjs validation/db-protection/privacy.test.mjs
```

Check that the database suite ran without skips. These local checks use PGlite and simulated identity. Repeat the following with test identities in the intended protected deployment before inviting members.

1. Confirm a normal account cannot access Cockpit and an administrator without recent MFA cannot read the dashboard.
2. Accept separate reviewer, minister, safeguarding and technical invitations. Verify each account sees only its queue. Revoke one and confirm a fresh API request returns 403.
3. Send a synthetic prayer report. Verify the reviewer can resolve it and the administrator sees only aggregate and audit information. Test escalation, the handover prompt, a new consent and withdrawal using two ministers.
4. Open a test Live session, submit a listener report, inspect attendance and end the session. Verify audio stops and the session disappears. Open, take and resolve a service incident. Confirm a known request appears in service telemetry.
5. Pause and restore a provider in the isolated test environment. Verify both the API response and the activity log. Sign out and verify all staff data disappears.

If a release fails, revert to a compatible server build while keeping the restricted runtime login. Preserve audit history and investigate migration failures on a separate database branch.
