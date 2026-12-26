# Promises elevation handover

Started 2026-12-26 UTC. User requested implementation of all non-AI phases, GitHub progress records, and physical-device testing reserved for the product owner. Do not add AI classification or AI moderation. Do not include secrets, credentials, production data or user-identifying test records in any notes.

## Baseline and branches

- Production source / distribution: release/android-21-download at a9a36f0075fd7b2b2af1bffffbe243adb1448e82, Android Build 21 source 8a677e05a0378ec2a2f12dcf3333dabd22a1575a. **Repository default main is a distinct legacy static site, not the active Promises application.** Do not merge into or overwrite main; base work on the active release branch.
- Integration branch: feature/promises-elevation-20261226. Isolate deliverables by phase; promote only after acceptance.
- Preserve existing APK signing identity, dashboard fixtures/navigation, Today, Prayer, Explore Faith, existing account data, and 66-book WEB library. No production deployment or configuration changes until review.

## Workstream ledger

| Stream | Branch | Status | Handover |
|---|---|---|---|
| P0A dashboard + first name + country + notification bell | feature/promises-elevation-dashboard-20261226 | Implemented; automated pass; staging/physical pending | docs/elevation/dashboard.md |
| P1 Scripture and reader | feature/promises-elevation-scripture-20261226 | Implemented; automated pass; publisher/physical gates | docs/elevation/scripture.md |
| P2 Gatherings parity (non-AI) | feature/promises-elevation-gatherings-20261226 | Implemented; local relay pass; deployed relay/physical gates | docs/elevation/gatherings.md |
| P3 Quiet Time, prayer, rhythms + non-AI Journey insight | feature/promises-elevation-rhythms-20261226 | Implemented; automated pass; native build/physical pending | docs/elevation/rhythms.md |
| AI emotional classification and AI moderation | Deferred by owner | Excluded | Future approved scope only |

## Mandatory gate / evidence criteria

Each workstream: flag disabled by default; independent enabled/disabled regression tests, additive data changes and safe rollback; unit/integration tests, visual and functional entry-point evidence as available; state what could not be verified. No real physical-device testing by agents; product owner will perform it. A code change, unit test or screenshot is not an end-to-end physical test. No unsupported claims.

For every progress entry: date, phase, source commit and branch, implemented vs partial/blocked, exact commands/test counts, visual verification scope and next action. Do not record keys, tokens, passwords, app secrets or private data. Do not copy live customer records. Continue on this ledger after each meaningful checkpoint. The full plan is [PLAN.md](PLAN.md).

## Updated scope (2026-12-26)

- Optional country field in user profile, Clerk and authorised Cockpit user management. Validate ISO code, provide clear/select/update, and no IP/location guessing.
- First name and country must persist from onboarding and user profile changes and appear correctly in Cockpit.

## Initial observations

- First-name persistence investigation has started; preliminary source review shows application profile PUT persists local database profile but not Clerk's first name, while Cockpit uses Clerk's name. Verify and fix both write/read paths; test existing and newly onboarded users without exposing customer records.
- NKJV online entitlement and complete offline rights not verified. Free app means non-commercial eligibility may apply; publisher terms still govern. No unlicensed full Bible bundling. BSB/WEB/LSV/FBV subject to confirmed exact publisher source rights.
- Prior Gatherings audit found local 45/45 live tests passed, but incomplete mobile studio controls, Figma direct comparison blocked, and public relay health probe returned 503. No production remediation has been authorised as part of source staging.

## Baseline verification checkpoint — 00:25 UTC

- Build 21 release baseline ran with Node 24, locked dependencies and a workspace-local npm cache. `npm test`: 269 passed / 1 skipped (published APK artifact test opt-in), 0 failures. `node --test validation/native/*.test.cjs`: 308 passed, 0 failures. These are pre-change tests, not acceptance of new features or actual physical-device verification.
- Country requirement incorporated into the full plan. First-name path independently confirmed: `server/modules/journey/repository.mjs` updates account-scoped profile JSON, whereas `server/modules/identity/providers/clerk.mjs` maps Cockpit staff directory names from Clerk's firstName/lastName. No current profile-to-Clerk update in that baseline path. New identity sync being implemented and tested on isolated branch.
- GitHub branch confirmed from actual release (not legacy main); connector-published tree matched local tree. No credentials were needed in shell, notes or repository.

## Integration verification checkpoint — 00:31 UTC

- Unchanged baseline DB protection suite `node --test --test-concurrency=2 validation/db-protection/*.test.mjs`: 29/29 passed, including restricted role, preview migrations, account isolation and live relay fixtures. Baseline Android Metro export succeeded (7.4 MB JS before new packs); baseline Next.js TypeScript check passed. These are baseline, not new-phase acceptance.
- Added test-only `elevation-device` EAS profile, enabled all non-AI flags only for isolated testing. Existing production/release profiles unchanged; release hook rejects elevation flags without explicit production approval, and candidate rejects wrong API/Clerk environment. `node --test mobile/elevation-release.test.mjs mobile/release.test.mjs`: 12/12 passed.
- Isolated migration gate requires exact testing Vercel project, host, branch and explicit stage flag; rejects unrelated project, branch, live identity or database. `node --test elevation-stage.test.mjs`: 1/1 passed. Actual staging and build are pending integration, not deployed.
- Added [physical-device acceptance matrix](PHYSICAL-ACCEPTANCE.md); owner verifies physical actions after candidate is available.

## Integrated checkpoint — 00:37 UTC

- Dashboard/profile, Scripture and Gatherings workstreams now integrated on this branch. Dashboard remote reference `30a4162111dd93c3a68693e9c894422e20218307`, Scripture `7cceb8e45a49934b4e899d088045c29aecac6b2e`, Gatherings `9b825b966232336d4f001300e4a3ec7d80a7fa6c`; each has its own handover and tests. Final Scripture follow-up for online-only gated reader remains in progress, and private spiritual workstream is finishing secure account sync.
- Combined `node --test architecture.test.mjs gathering-elevation.test.mjs scripture-elevation.test.mjs`: 16/16 passed; real mixed PCM traversed signed local relay/FFmpeg to admitted MP3 listener and lease revocation closed it. `node --test --test-concurrency=4 validation/native/bible.test.cjs validation/native/elevation-dashboard.test.cjs validation/native/live.test.cjs validation/native/studio.test.cjs`: 25/25 passed. These are actual mounted app/loopback integration tests, not deployed-relay or physical-device proof.
- Dashboard initial integration `node --test --test-concurrency=2 validation/db-protection/elevation-dashboard.test.mjs validation/native/elevation-dashboard.test.cjs mobile/elevation-release.test.mjs elevation-stage.test.mjs`: 8/8 passed; subsequent bank of rollback/erasure tests is included in final integration rerun.
- Bible packs BSB, LSV, FBV and retained WEB verified 66 books / 1,189 chapters per edition with source/checksum provenance. All have verified offline local source records, with omissions explicitly identified. Online NKJV remains permission/entitlement-gated; no protected NKJV text is bundled. The public source snapshots are used as licensed, not relabelled as a different revision.
- Staging API config and media endpoint responded 200 with development identity (no keys captured) and existing WEB; live API remains separate. No stage or production settings/deployment changes yet. Candidate flags and migration test remain gated.

## All-feature integration checkpoint — 00:42 UTC

- All four non-AI workstreams have published committed source and handovers. Private spiritual workflow: `fdbfc743e1a7bfdc08e9dbacd312bc8e2820a79c`; Scripture online-reader follow-up: `34bc0d5ad5ec7a29bd21e0fe6ff9d474069a05cd`. Contrasting approved online availability vs metadata-only entitlement is enforced; publisher approval flags are still unset. The actual reader default is online-only when explicitly approved; new check-ins and gathering use the selected licensed offline edition.
- Combined dashboard+private prayers+Rhythms+transport/PGlite tests `node --test --test-concurrency=2 validation/db-protection/elevation-dashboard.test.mjs validation/db-protection/privacy.test.mjs validation/native/elevation-dashboard.test.cjs validation/native/spiritual-rhythms.test.cjs mobile/spiritualRhythms.test.mjs mobile/spiritual-sync.test.mjs architecture.test.mjs transport.test.mjs`: 45/45 passed. All-flags native test verifies actual dashboard, Bible bookmark, private note exclusion from Journey insight, account switch and prior fixtures.
- Full integrated regression before final isolated relay follow-up: `node --test --test-concurrency=4 *.test.mjs mobile/*.test.mjs validation/native/*.test.cjs` 692 passed / 1 opt-in artifact test skipped / 0 failed. Earlier integrated Android Metro export passed (20 MB unminified JS including four source packs). Final rerun follows relay integration.
- Added non-secret feature flags exclusively on existing isolated testing Vercel project. No production service changes and no credential values inspected or written. Do not enable YouVersion display approval or live relay flags until real entitlement/infrastructure approved. Staging deployment pending exact integrated verification.
- Public authoritative DNS lookup for configured production media host returned NXDOMAIN; HTTPS health is not 204. No persistent authorized relay host/isolated DNS provisioning found. Separate staging host support has been implemented and verified locally by Gatherings workstream. Real deployed audio remains an infrastructure release gate, not an unimplemented mixer.

## Candidate build and regression gate — 00:45 UTC

- Exact code candidate: `d34ee54534c1e261c357f69a65cb4ef47c0b3e89` (integrated code tree confirmed by GitHub connector). Final isolated relay workstream: `225d38c3848e1f3ff26023fbaadcbba63b5de15a`.
- Final integrated regression: `node --test --test-concurrency=4 *.test.mjs mobile/*.test.mjs validation/native/*.test.cjs` = **696 total, 695 pass, 0 fail, 1 skipped** (opt-in prior APK artifact). Final actual restricted database/PGlite suite: `node --test --test-concurrency=2 validation/db-protection/*.test.mjs` = **34/34 pass**. Combined total 729 pass, no failures, one skip. Tests cover old flags-off flows and all approved flags enabled together; local relay uses real FFmpeg and signed loopback traffic.
- Site: `npx --no-install tsc --noEmit` and `npm run build` in site passed. Next static generation 9/9, including Console and Cockpit. Android Metro export with candidate flags passed (20 MB unminified JS); not a native Gradle compile or device test.
- Expo Android candidate queued (signed internal testing profile `elevation-device`, never auto-submit): build `86cc31b3-52c2-4b44-a615-9b10f461eef8`, exact source `d34ee54534c1e261c357f69a65cb4ef47c0b3e89`. See [Expo build](https://expo.dev/accounts/promises-app/projects/promises/builds/86cc31b3-52c2-4b44-a615-9b10f461eef8). Pending final build and artifact verification; do not install until candidate and isolated API are verified.
- Vercel isolated testing project deployment queued: `dpl_28ogrBHmiiri5YJJMCA2eD2LsU5Y`, exact same source, public API alias target `https://ignite-promises-testing.vercel.app`. No public production deployment/configuration or Build 21 download modification. Stage feature flags configured alone, separate relay mode `test` but **no** relay signing key/phone enablement, and no NKJV publisher display approval enabled.
- Next: verify candidate status and signing identity, stage migrations/HTTP/authenticated flows, development Clerk profile and metadata-only entitlement check, then provide physical acceptance checklist. Figma direct comparison blocked by Starter rate limit; relay hostname unprovisioned; full offline NKJV remains license-blocked. Do not claim these have passed.

## Staging verification checkpoint — 00:54 UTC

- Initial isolated deployment `dpl_28ogrBHmiiri5YJJMCA2eD2LsU5Y` **READY** on `https://ignite-promises-testing.vercel.app`, exact application commit `d34ee54534c1e261c357f69a65cb4ef47c0b3e89`. Build log confirmed isolated schema migration and restricted role. Public `/v1/config`: HTTP 200, development identity, country and profile-name-sync capabilities true. `/v1/media?id=worried`: 200 WEB. Unauthenticated protected notifications, spiritual state, prayer shares, staff members and both NKJV queries: all HTTP 401. Console/Cockpit rendered public shells. No production account sign-in attempted.
- Actual local capacity rehearsal (not internet/server capacity): `node services/live-relay/check-capacity.mjs` 300/300 delivered synthetic frames, overflow refused 503, p95 first byte 412ms, publisher-loss shutdown 31ms; `--phone` real PCM→FFmpeg MP3 300/300, p95 353ms, overflow 503, shutdown 27ms. Admission-probe mock only. No remote load generation.
- The old consumer web app is intentionally redirected to the public landing page; the isolated Console shows Clerk Development mode. To verify actual identity provider and catalogue without any credential disclosure, added a one-shot exact isolated-environment build-time probe at verification-only commit `3f6e54630e85ff534fb8c02ccdb6ce15acde87ab` (`scripts/elevation-provider-check.mjs`, guarded build migration hook and scope test). Application/runtime and Expo candidate source remain unchanged. Explicit verification-only staging deployment `dpl_41kQaHEnBHLWSuC4Tia4eiZCQjC9` is queued. It must use synthetic development identity only, check metadata without retrieving protected text, and erase the test fixture. Remove/disable the one-shot flag after verification. Do not log credentials, JWTs, provider response bodies, user IDs or synthetic email addresses.

## Signed candidate and real provider acceptance — 00:58 UTC

- Expo internal candidate **FINISHED**, versionCode 22, app `com.onenetservers.ignitepromises`, source `d34ee54534c1e261c357f69a65cb4ef47c0b3e89`, build `86cc31b3-52c2-4b44-a615-9b10f461eef8`. Downloaded exact APK; SHA-256 `f04b51e01b783b48823f626d1ccae7c22b03a88e1af9a88e72d571797cbd0824`; Android APK signature verified v2; signer matches existing Build 21 SHA-256 certificate `1d48d150f2ad43fddf2207b4e0140bdf725b45b8a9b292ab365dbec52db753f3`. Gradle output compiled both `promises-focus` and `promises-live-audio` Kotlin release modules and finished successfully. Packaged DEX retains both Expo module names, manifest has notification-policy access and boot receiver, Hermes bundle contains testing API and new feature/translation UI strings. No physical device installation or production APK publication. Private candidate download delivered to owner, with same package overwrite warning and [physical checklist](PHYSICAL-ACCEPTANCE.md). Do not use the testing APK as a live release.
- Final verification-only isolated deploy `dpl_51wt8XbRUgEGC5XcH2oY8TP6NLif` READY at `https://ignite-promises-testing.vercel.app` from script/docs-only commit `61e24b4544bb7ab35d211ae9dd14efb8b423d0e2`; runtime application unchanged from `d34ee54`. Real authenticated native-style development Clerk/Neon checks in build logs: terms GET 200, consent POST 200, profile PUT 200, exact database read-back, real Clerk first name and country, country clear, verified staff directory mapping and ordinary-member staff denial. Synthetic identity and scoped stored data cleanup passed. One-shot provider check flag disabled for subsequent deployments. No real user's account was changed.
- Actual YouVersion app-key metadata HTTP 404; authenticated staging entitlement probe returned `not_entitled`; display approval disabled. Protected Bible text never requested. Offline NKJV rights remain unavailable; four redistributable editions shipped. This is an external rights restriction, not a missing reader implementation.

## Additional owner request — Vercel media hosting

- Owner specifically chose Vercel for Gatherings relay. Created separate `promises-media-relay` and `promises-media-relay-testing` projects, attached verified custom domains. DNS owner added records, Vercel DNS inspection confirmed both exact CNAMEs, no misconfiguration: `media` → `99a6cab6df3df8c2.vercel-dns-017.com`, `media-testing` → `f8331cb0160da988.vercel-dns-017.com`. No live media deployment/secret/phone relay enablement yet.
- Existing persistent relay expects single-process in-memory streams and long connections. Vercel functions are limited to 300 seconds on Hobby, and listeners may reach different instances ([official WebSocket docs](https://vercel.com/docs/functions/websockets)). Separate Vercel-compatible adapter workstream is underway: Redis transient Pub/Sub state, distributed ownership and controlled publisher/listener regrant. Do not point public API relay credentials to an untested endpoint or reuse Bark Rush production Redis. A distinct broker is required; free or approved paid limits must be checked. Vercel media must pass real multi-instance stream/reconnect/admission/revocation checks before activation; Build 22 remains the verified non-relay testing candidate.
