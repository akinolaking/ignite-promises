# Build 24 cross-role acceptance — 2026-12-26

## Scope and release gate

Signed Android candidate remains the isolated-testing APK (Expo build `8ce2d07d-d620-4b5a-a826-2ddbe9eb9430`, source `55024f6002f3e539f438026b29fe09706c049885`, versionCode 24). No production release or configuration was changed; public Build 23 remains the release. The web-only ministry fix does not alter the APK or database schema. AI and physical handset/live audio acceptance are excluded from this change.

## Fresh verified hosted acceptance

Run on the isolated Vercel test project, restricted staging database role, Clerk development instance, disposable marker-bound accounts, and genuine email-code sessions (not actor tokens or session mocks).

- [Fresh hold run](https://vercel.com/akinolakings-projects/ignite-promises-testing/6rvLCydeDN2yExp7cpj5xKmu2g81): 14 staff workflow checks passed; 18 member workflow checks passed. 0 failures. One member-only test intentionally blocked staff approvals/editorial aggregates/full prayer-responder delivery because that member harness does not have authorized roles; the separate 14-check genuine role run covered those.
- Admin: member identity, country, account restrictions; staff invitations/acceptance; feedback triage and private receipts.
- Technical support, safeguarding, prayer reviewer: distinct scoped queue access; denied unrelated queues, directory, controls, and ministry.
- Ordinary members: denied staff/editorial routes, account-only consent/profile, feedback, prayer lifecycle, scripture-linked responses, Today vote/clear and seven-slot feed, faith save/follow.
- Prayer volunteer: application, explicit approval, anonymous board moderation/pinning, scripture reply review, owner-only completion/link/answered/undo.
- Minister: verified application/correction/resubmission/invitation/induction; unrelated accounts denied.
- Contributor/admin: verified invite/claim, faith draft/approval/publication and retirement, seven-day Today submission/publication, private aggregate feedback threshold, isolation.
- Source/fresh restricted DB and mounted UI evidence from signed-candidate handover: 858 passing automated tests; previous browser adaptations reviewed separately (not native instrumentation).
- Web-only ministry regression fix: 16 tests passed, zero failures/skips; site typecheck and static export passed. The former Cockpit destination jumped to the Live Console instead of the minister's actual inbox. Restored a role-verified `/ministry` route with same-origin links in Cockpit/Live Console. See WEB-MINISTRY-INBOX.md.

## Live browser checks (not mocks, isolated stage)

1. Super admin signed in through real development Clerk email-code. Opened Overview, Members, Today, Staff access. Exact synthetic member search returned one active verified member with United Kingdom; private journal not exposed. Staff access showed four separate active assignments.
2. Contributor signed in through real email-code. Only own editorial series appeared; seven-day controls and 250-word reflection fields visible. Direct Cockpit navigation denied access (no admin workspace).
3. Minister signed in through real email-code on the patched stage. A test requester created a private care case through authenticated API; assigned minister saw no intention before acceptance, clicked Accept, saw synthetic intention only afterward, submitted and confirmed a reply. UI showed “Reply sent” and `responded`. An independently authenticated original requester read back the exact reply and status.
4. Same-environment Minister inbox → Live Console link and reciprocal link verified. Created a private test gathering, observed host workspace and off-air/muted controls, co-host settings, admissions, QR and guests; ended gathering and verified “Gathering ended.” No audio was started. No physical device, actual co-host/member media transport, or physical microphone acceptance is claimed. Web console Scripture dropdown retains its existing curated passages; the mobile searchable picker has separate mounted-source coverage.

Patched test [seed and web deployment](https://vercel.com/akinolakings-projects/ignite-promises-testing/C73PQdkBMuS5Z12Ms2sHNByCmMp7); [member reply and cleanup](https://vercel.com/akinolakings-projects/ignite-promises-testing/jEAJAxWxKHFnVZFq8tNWu6ER5mVh): 6 passed, zero failures/blocked. Exact marker verification, role offboarding, content retirement, account privacy erasure, session revocation and Clerk deletion passed for all nine held disposable accounts. Earlier separate member fixtures were also removed. The private test gathering was explicitly ended. Stage-only QA configuration reset; no live-production writes or release promotion.

## Open acceptance gates

- Signed APK integrity, version and original signing certificate verified independently; Android binary was **not installed or opened**. Free Expo account has no hosted simulators; free local Android emulator had no hardware virtualization and the cloud computer restarted before the emulator booted. Physical testing remains with the owner. Native role workflow, update-over-23 state retention and physical audio/host/co-host/listener checks remain open. No paid upgrade authorized.
- Browser roles technical support/safeguarding/prayer reviewer and member were actually checked through the authenticated hosted APIs, not individually signed into all of their UI pages. Prior mounted UI tests are separate evidence.
- Do not promote the testing-connected APK to the public download or promote the web fix to the live production project until approved.
- No AI implementation or protected NKJV entitlement is claimed. Keep licensed offline defaults and earlier non-AI regression gates intact.
- Secure configuration remains in the provider, not in this handover. The QA-only harness belongs on `feature/promises-build24-acceptance-20261226`, not the public release branch. No secrets/credentials or disposable identities included.
