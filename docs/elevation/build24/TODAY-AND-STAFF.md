# Build 24 · Today, rhythm and staff scope

Baseline: published Build 23 source `5b5a4ce`, handover head `827100af`; the changes here are gated by `EXPO_PUBLIC_PROMISES_REFINEMENT_V4`. No backend/data/permission schema, editorial content, production deployment, billing policy or AI changes.

## Member changes and preservation

- Today dashboard: the compact Today devotional tile is separate and remains available, after the original check-in/recap, personal Promise, Music/Go live/Pray and Today so far. This protects the Figma first-fold flow and Build18/Build23 affordances rather than moving all of them below a new large devotional. At narrow/large-text width the artwork stacks, not the copy. Greeting uses the existing exact 15% reduction; the existing notification badge counts real unread only.
- Today devotional: actual untruncated Scripture/reflection/prayer, all seven day slots and locked future state remain intact; a narrow day-picker shows the horizontal scroll affordance. Contributor subscribe/browse actions are compact, the active step and full Scripture remain explicit. Local Back first handles the directory or preceding step, then the parent; mutation-in-flight blocks a premature local close. Finish and explicit saves retain their previous independent meanings. The root integrates `backRef` for the same behavior on Android hardware Back; no account-scoped mutation was changed.
- Notifications: date groups from actual local timestamps, compact timestamp on ordinary width, full accessible detail and stacked time at narrow/large text. Actions still use the existing acknowledged read/unread/all/refresh/pagination and exact approved route/thread; failed acknowledgements leave the row and unread state intact. Initial pending history is not described as an empty inbox. No listening history, no fake count, no duplicate Back.
- Existing feeling recap labels partially loaded history (cursor/locked history) and takes the user to Journey/History; it retains explicit check-in, 7/30 days and no implied diagnosis. The devotional is not merged with saved private entries.
- Quiet Time: restrained icon card, compact duration choices and simple progress bars driven by existing deterministic 4-step timer; no timer or focus behavior replaced, no automatic practice write. Completed practice remains an explicit acknowledged save; ending without saving remains available. Dashboard rhythm card shows only actually scheduled practices (not a Check-in reminder), including real next day/time and attention indicators when native notification permission/error requires it.
- One existing unified prayer/check-in/practice schedule still serves both settings and spiritual rhythm. The compact row has one editing control; recording a practice is independent. Time/day picker uses the same stored values; sheet Cancel/Android Back confirm unsaved changes. Pause, snooze, retry, permission recovery and actual schedule installation all remain. No new native notification service or DND logic.

## Reference audit

Read the original seven Today/dashboard exports and visually inspected all seven, plus the original notification and reminder references. Modern Today/quiet/rhythm content is a Build23 extension, not in those frames, so current data and latest product directions take precedence over historic guest or paid options.

Reviewed all 13 actual staff Figma frames against current mobile and web source (not a native rendering of those screens):

| Figma export(s) | Current implementation and decision |
|---|---|
| OPS role preview | App staff workspace gates assigned roles, groups care/review vs operations, retains two-step account controls and management in web. Do not create sample workspaces or unapproved role access. |
| C_MIN assigned ministry inbox, C_REPLY review minister reply | MinisterConsole actual assigned inbox/accept/reply via authenticated server, correction/invitation/consent phases, no premature reads. Do not replace real flow with sample cases or bypass review. |
| C_SAFE safeguarding intake/assign | Safeguarding current scoped intake, reviewer handoff and eligible controls; same concern/report boundaries. |
| C_TECH technical incident, C_FIXED resolved | TechnicalSupport request-level response time (not fabricated reconnect count), exact redacted events and separate resolution receipt. |
| STAFF assignments, C_CASE liaison, C_WORK in review | CaseReview actual scoped assignments, reference/liaison, timeline and role review actions. |
| C_INTERVENE level 3, C_RESOLVED closure pending, C_UNRESOLVED next steps | CaseReview real status transitions, safeguarding retains closure authority; no extra data disclosed. |
| C_FIN Finance provider summary | Historical illustrative payment count is excluded from current free mobile model. Existing web admin finance controls retained without enabling Pro or changing production. |

Web Cockpit source: `site/app/cockpit/Cockpit.tsx` validates role and permitted workspace every load; Members shows actual country and first-name source/readback; Access/Overview role assignment/filter/audit/page controls; existing feedback, anonymous moderation, editorial and ministry queues validated by real restricted-role SQL tests. Today editorial private feedback threshold remains in `site/components/TodayEditorial.tsx` with no public counts. Existing feature controls remain unchanged; no runtime staff UI/security defects found in this source mapping that warranted changing those files in this workstream.

## Verification

1. Directed baseline suite (51 passed, zero failed):
```
node --test --test-concurrency=3 mobile/recap.test.mjs mobile/reminders.test.mjs mobile/unified-reminders.test.mjs validation/native/{elevation-dashboard,battle-today,build23-dashboard,spiritual-rhythms,reminders}.test.cjs
```
2. New mounted V4 tests and independent staff/security replay (56 passed, zero failed):
```
node --test --test-concurrency=3 validation/native/{build24-today,case-review,ministry,safeguarding,technical-support,prayer-board}.test.cjs validation/db-protection/{build23-feedback,build23-ministry-stage,prayer-board,today-v2,elevation-dashboard}.test.mjs
```
Five V4 tests: 390dp and 320dp/1.5x Today entry and untruncated reflection / exact vote-save and locked future behavior, incomplete loaded history, inbox retry/date groups and exact destination, one real simulated notification schedule across both routes with discard and explicit staged Quiet Time completion. Other tests exercise role scoping, denial, stale/background actions, real restricted PGlite DB privacy/erasure and exact 84-card revision preserving identifiers. The mounted RN renderer exercises actual source but does not establish native visual acceptance. No physical live audio or real handset notification delivery was attempted; retained app/production policy, integration and final signed upgrade must be verified separately; no test private member data copied.
