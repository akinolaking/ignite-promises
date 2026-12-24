# Promises staff operations

Cockpit serves internal staff. Console serves hosts and assigned ministers. Members manage their own reports and care requests in Prayer and follow-up. Access checks run on the API even when a page is opened directly.

## Independent case review

The assignment queue is disabled by default. Apply the updated `operations.sql` in the normal migration sequence. Configure these server variables only in the intended environment.

| Variable | Required value |
| --- | --- |
| `PROMISES_INDEPENDENT_REVIEWS` | The exact string `true` enables the service once both settings below validate. |
| `PROMISES_INDEPENDENT_REVIEWERS` | A JSON array of approved reviewers. Each object has the verified Clerk `id`, an approved display `name` and a boolean `verified` set to true after the organisation checks the reviewer’s identity and qualifications. |
| `PROMISES_REVIEW_LIAISON` | A JSON object with the safeguarding team's `name` and approved shared inbox `email`. Use a role address. Keep member contacts out of this setting. |

Use a separate test identity for rehearsal. The reviewer must have accepted the current terms and cannot hold another active staff role. An administrator or safeguarding lead with a second factor verified in the last five minutes can assign an already escalated care case. The assignee must be distinct from the requester, minister and assigning staff member. An existing concern category is preserved.

Staff read the queue at `GET /v1/reviews?scope=staff`. Independent reviewers use `GET /v1/reviews` and see only their own assignments. Reads, starting a review and recording an outcome require a second factor within 60 minutes. The API excludes care messages, submitted evidence and member identities. A request for intervention or an unresolved finding returns the escalation to safeguarding. The independent finding never closes the member's case. A rehearsal provides no safeguarding sign-off.

## Prepare the environment

1. Use Node.js 22 or newer and a separate Neon database for each environment. Apply the SQL files as one schema owner in this order — `schema`, `live`, `production`, `journal`, `billing`, `live-audio`, `operations`, `partners`, `transport`, `privacy`. Each filename ends in `.sql`. The dedicated branch preview uses [the preview migration](../scripts/preview-db.mjs) with its own role and schema. Run the same sequence on a fresh test database before upgrading an existing deployment.
2. Follow [database setup](README.md) for the production `promises_runtime` login, pooled TLS connection and `DATABASE_URL`. The owner connection belongs only in migration tooling. The API establishes transaction-local database context. A pooled connection must lose that context when the transaction ends.
3. Configure matching Clerk publishable and secret keys and trusted HTTPS origins in `APP_ORIGIN`. Enable a second factor, enrol staff and verify the Clerk session reports a second-factor age. Cockpit and the ministry endpoints require a verified second factor within 60 minutes. An absent or stale claim returns `403 mfa_required`. Complete a new two-step sign-in. Invitations, acceptance, revocation, returning a ministry application, provider changes, material publication decisions and emergency closure require a factor within five minutes.
4. Set `PROMISES_SUPER_ADMINS` on the server to the comma-separated Clerk user IDs of approved administrators. Use distinct accounts per role. No app action can assign a super administrator. Optional bootstrap settings are `PROMISES_REVIEWERS` for reviewer IDs and `PROMISES_MINISTERS` for a JSON array of objects with `id`, `name` and `ministry`. Bootstrap access lasts until the configuration is changed and redeployed. Use time-limited invitations for normal onboarding.
5. Set each provider credential in its intended Vercel environment. Cockpit can pause new music, Scripture and AI drafting requests. Its switches do not rotate secrets, grant licences or prove provider availability. Rotate credentials in the hosting vault, deploy and verify with a sample request before enabling the integration. Keep the previous credential valid until replacement verification succeeds. Never paste a key into a staff form.

## Upgrade and consent

Use the current Live migration before installing Operations. The room health query reads aggregate counters from the updated visits and sessions. The app asks for the 2026-12-14.2 notice. Refresh the web app and replace older mobile builds before testing. Old clients that omit adult eligibility cannot start or reroute messages. The consent screen still offers deletion and a way to stop prayer partner sharing without accepting the update.

## Assign and review access

In **Cockpit → Staff and ministers**, enter the verified Clerk ID, display name and role. Complete identity verification outside the application first. Ministers and safeguarding staff also require affiliation and safeguarding checks. The recorded attestations capture the administrator’s confirmation.

An applicant who has accepted the terms and has a second factor can use **Console → Minister inbox → Apply or check application**. They declare safeguarding training and conduct commitments and indicate how their affiliation can be checked. Do not upload documents or referee contact data. An independent administrator verifies identity, affiliation, age, safeguarding and a reference outside Promises and can issue a 30-day invitation from **Ministry applications**. For corrections, return the application with a reason. The applicant can withdraw and submit again. A pending record prevents a parallel direct invitation. Acceptance is still required before the profile enters the directory.

Tell the intended person where to sign in through your approved communication channel. There is no outbound invitation email. They must accept from their own account within 24 hours and acknowledge induction. The approver selects a term of 1, 7 or 30 days. Pending invitations are capped at 24 hours on upgrade. To change roles, revoke the previous assignment and issue a new invitation. Revocation applies on the next server request. Clear a shared device immediately by signing out.

| Role | Workspace | Permitted work |
| --- | --- | --- |
| Administrator | Cockpit | Manage access, review materials and Live reports, stop sessions, operate provider switches and view service health, aggregate usage and audit records |
| Prayer reviewer | Cockpit | Review explicitly submitted prayers, flag and resolve reports from other people |
| Technical support | Cockpit | Read service telemetry and open, claim or resolve assigned incidents |
| Safeguarding | Cockpit | Claim escalated or overdue requests and prompt a member to choose another minister |
| Minister | Console | Accept and answer assigned care requests, raise an alert and submit materials for review |

Members confirm they are adults before selecting a minister. This is a self-declaration. No date of birth is requested. People who choose younger or unsure get guidance to a trusted adult. The final preview displays the recipient, message and optional reply preferences. Only a personal message goes to the chosen minister. No private faith decision creates a request automatically.

A minister sees the message only after accepting the request. Alerts show a random case reference, status and timing. They appear when a minister escalates or a request waits 24 hours. The staff member who takes an alert can send a fixed in-app prompt. The member chooses a different minister and supplies a new message with fresh consent. The replacement and removal of the previous message happen in one transaction. A member can withdraw a request at any time. Before planned offboarding, hand over active incidents and ask members with outstanding requests to select another minister.

A member can reply to an answered request up to three times before it closes. A minister may return an assignment for a conflict, which removes its messages and prompts the member to choose again. A concern closes contact. Only the safeguarding queue receives the reason and timing. After claiming the case, a duty reviewer can see the latest reply only when the reporting member opted to include it. The assigned minister and requester cannot act on that case as safeguarding staff. Withdrawal clears the earlier turns and closes access to evidence. There is no staffed response guarantee or automated external notification.

A report owner can ask once for a second review of a completed prayer report. The original reviewer is excluded at database level. The reviewer sees only the submitted prayer and reason. A concern finding is recorded for follow-up. It does not suspend a model. Publication of a ministry resource requires explicit rights and readability attestations. A returned resource can be edited and resubmitted as a new record.

## Monitor operations

- **Live now** excludes future and ended sessions. Attendance uses recent unblocked visits. The waiting count is separate. Browser audio connections reflect recent heartbeats. A configured external broadcast does not establish that audio is arriving. Confirm a rights, safety or abuse reason before ending a session.
- **Activity over seven days** counts first consent records, retained entries and room creation by UTC day. These are not account registrations or unique listeners. Temporary browsers can use multiple seats. Browser startup delay, playback starts, stalls and reconnects are self-reported aggregates. Capacity estimates cover the supplied bitrate and duration only. Validate cost and throughput separately.
- **Staff activity** filters the latest 250 entries by actor, role, action or reference. Denied access is recorded after authentication on a best-effort basis. Dashboard read events are limited to one per actor per fifteen minutes. System logs show server requests and Network logs show browser round trips. Attach a retained request ID to an incident and record its outcome on closure.
- **Service health** shows a rolling 15-minute view of retained requests. The log displays the latest 60. On Vercel the API stores only a random request identifier, allowlisted endpoint and method, timestamp, status and elapsed milliseconds. Reads exclude records older than seven days. Writes prune expired records and periodically trim toward 10,000 rows. High traffic can shorten the visible window. Check the deployment logs for `telemetry.missing` if counts stop advancing. Use payment provider records for billing reconciliation.
- **Content and providers** counts first recorded consent separately from subsequent preference updates. These counts cannot measure Clerk accounts that never completed consent. Seven-day prayer sources and readings use saved entries only. Each displayed group requires at least five distinct accounts. Unsubmitted on-device inferences are invisible. Prayer report source labels describe what the client submitted.
- **Staff activity** lists the latest 250 actions. Incident opening, claims, resolution, invitations, handovers, reviews, provider changes and session stops produce audit events. Member notes and care messages stay outside the activity log. Open incidents are manually triaged. Set up external paging separately if required.

## Rehearse input privacy and provider rotation

Run the [client and adapter checks](../phase2-security.test.mjs) and [transactional request-limit test](../validation/db-protection/phase2-security.test.mjs) with synthetic data. The local database queues concurrent calls in one engine. Repeat provider and rate-limit acceptance in the isolated deployment to measure its pooled connections and limits.

Review the complete input paths before launch. Worship recording selections and set lists stay on the device. Broadcast audio starts only after the separate permission step. A restored recording list clears its previous rights confirmations. Journey exports are private JSON downloads or files explicitly handed off by the member. Verify cancellation and account switching using synthetic data and delete the test export afterwards. Invitation QR codes hold a public room link, and the guest supplies any access pass separately. Compare a synthetic permitted and rejected request with the service and deployment logs using only request IDs, statuses and timing.

Have independent safeguarding reviewers assess held-out examples in a separate review. Record aggregate false-positive and missed-disclosure counts alongside any intended language or audience limits. The existing safety check is a local routing aid for English inputs. Keep personal material and raw prompts out of diagnostic and review logs.

For a credential rehearsal, use the provider's isolated account and the matching preview environment.

1. Confirm the deploy identity can use the replacement credential and the designated vault operator can replace it. Verify an application administrator and technical Cockpit user have no credential read-back through Cockpit, application configuration or the hosting role assigned to them.
2. For a routine rotation, verify the replacement on the exact preview deployment with a synthetic request. Rehearse rolling back to the prior compatible deployment while its credential is still authorised. Restore the replacement, retire the previous credential at the provider and verify its retirement through the provider's status and an approved synthetic check.
3. When a credential is suspected compromised, revoke it and pause the affected integration or disable its ingress as appropriate. Rehearse recovery using a clean replacement and a compatible deployment. Keep the compromised credential retired.
4. Record the environment, provider, deployment, operator, operation, timestamp and outcome from the vault and provider audit views. Use a non-secret key reference where available. Capture the separate Cockpit pause and resume audit if used. Keep credential values and private request contents out of screenshots, tickets and log exports.

## Verify a deployment

Run these checks from the repository root.

```sh
npm ci
npm ci --prefix validation/native
node --test operations.test.mjs architecture.test.mjs phase2-security.test.mjs validation/db-protection/preview.test.mjs validation/db-protection/privacy.test.mjs validation/db-protection/phase2-security.test.mjs
```

Check that the database suite ran without skips. These local checks use PGlite and simulated identity. Repeat the following with test identities in the intended protected deployment before inviting members.

1. Confirm a normal account cannot access Cockpit and an administrator without recent MFA cannot read the dashboard.
2. Accept separate reviewer, minister, safeguarding and technical invitations. Verify each account sees only its queue. Revoke one and confirm a fresh API request returns 403.
3. Send a synthetic prayer report. Verify the reviewer can resolve it and the administrator sees only aggregate and audit information. Test escalation, the handover prompt, a new consent and withdrawal using two ministers.
4. Open a test Live session, submit a listener report, inspect attendance and end the session. Verify audio stops and the session disappears. Open, take and resolve a service incident. Confirm a known request appears in service telemetry.
5. Pause and restore a provider in the isolated test environment. Verify both the API response and the activity log. Sign out and verify all staff data disappears.

If a release fails, revert to a compatible server build while keeping the restricted runtime login. Preserve audit history and investigate migration failures on a separate database branch.
