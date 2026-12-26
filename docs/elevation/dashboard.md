# Dashboard, profile identity and notification handover

Status: implemented and locally verified on the isolated dashboard workstream. Base: released Android 21 web/API source `a9a36f0075fd7b2b2af1bffffbe243adb1448e82`. This is not a production promotion or physical-device sign-off. Merge the workstream onto the other elevation phases, not the unrelated legacy `main` tree.

## Scope and decisions

- Dashboard: independently enable the spacing revision. Existing Today, mood check-in, recap, Music, Live, Pray, personal promise, saved verse, Journey and shortcuts remain in their original order. Greeting (including first name) uses 27 × 0.85 = 22.95, or 23 × 0.85 = 19.55 on narrow windows. Section spacing is responsive rather than fixed-height folds.
- Root cause of name discrepancy: onboarding and profile edits already saved `profile.name` via the owner-scoped `PUT /api/me` to Neon; no Clerk user update was made. Cockpit's member management used only Clerk first/last name (otherwise email). Explicit name saves now synchronize the verified current Clerk account. Legacy accounts with a blank Clerk name can reconcile through an explicit authenticated `repairName` action after consent; the server reloads the existing owner's name rather than trusting a submitted repair value, and does not override a nonblank Clerk name. The MFA-protected admin directory now falls back to the existing profile name while Clerk is blank (and identifies that fallback). It fetches only names for the current 25-person Clerk page, never journals, ages or account settings. No silent wholesale rewrite of existing identities.
- Country: optional searchable ISO-3166-1 alpha-2 country (249 codes) in mobile setup/edit and web settings; no inference from IP/device/locale. Country is stored in the owner's existing profile, with canonical code validation in client/API/database, and copied to Clerk **private** metadata; only the authenticated owner and authorised Cockpit directory can see it. Null clears it. No country filter or other demographic access added.
- Identity stores cannot commit atomically. DB saves are idempotent; if Clerk fails, no success is acknowledged for the identity change. Retry the same edit. Other changed settings omit untouched identity fields in the gated client, and are not blocked by a provider outage. A concurrent edit is detected by readback and returns a conflict rather than confirming stale values. Legacy fallback covers a blank provider name; when a provider already has a different nonblank name, it is not silently rewritten without an explicit edit.
- Bell now opens a real scoped in-app notification centre. Badge is derived from actual unread records. Read, mark unread, mark all, refresh, pagination, empty, error and offline state, safe deep links to Journey/Requests/Prayer partners and retained listening activity are implemented. Account-scoped read receipts persist in Neon, with RLS and FK cascade on account erasure.
- Real event sources: saved Journey check-in, care request response, verified and active prayer partner shared check-in, partner check-in request, call request and prayer acknowledgement. Partner events disappear when sharing ends/expires; only generic metadata and the original shared timestamp are exposed. No journal/feeling/response text, other person's name, URL, or provider credential in notification rows. Recent inbox is bounded to 90 days/500 source events and 25 per page. Partner share lifetime remains governed by native existing partner permissions.
- Current co-host invitations use codes/seat capabilities without a durable recipient account until redemption, and device reminders are local OS scheduling, not a durable server event. Do not invent inbox items for them. If adding durable addressed invitation/reminder models in another phase, add a real recipient-scoped event source and tests rather than a fake badge.

## Feature gates (all off by default)

| Scope | Gate |
| --- | --- |
| Dashboard layout | `EXPO_PUBLIC_PROMISES_DASHBOARD_V2=true` |
| Notification centre (server / native) | `PROMISES_NOTIFICATIONS_V2=true` / `EXPO_PUBLIC_PROMISES_NOTIFICATIONS_V2=true` |
| First-name sync (server / legacy native repair) | `PROMISES_PROFILE_NAME_SYNC_V2=true` / `EXPO_PUBLIC_PROMISES_PROFILE_SYNC_V2=true` |
| Optional country (server / native) | `PROMISES_PROFILE_COUNTRY_V2=true` / `EXPO_PUBLIC_PROMISES_PROFILE_COUNTRY_V2=true` |

Web identity receives only the feature-enabled booleans (not private settings) in public config. Enable matching server and client gates on the isolated staging project after schema migrations, then separately enable production if accepted. Production credentials/signing material are intentionally excluded. Rollback by disabling the corresponding flag and rebuilding native (or rolling back an exact approved APK); retain additive DB data and the original read paths.

## Migration and integration

- `db/schema.sql`: idempotent optional country code constraint.
- `db/notifications.sql`: new read-receipt table, owner RLS, permission grants, owner profile FK cascade. Apply before `db/privacy.sql`; included in preview/production SQL generator and DB documentation.
- `db/privacy.sql`: restricted admin directory name-only fallback function. Reapply as final privacy migration.
- `db/operations.sql`: allow the new notification route name in metadata-only request telemetry.
- `/v1/notifications` plus legacy `/api/notifications`: version map, Vercel rewrites, auth allowlist, rate bucket, typed OpenAPI contracts. Country and repair fields in profile contract, country and fallback source in staff-only directory response.
- For integration, keep all independent changes to shared `mobile/App.js`, `mobile/Account.js`, `mobile/Today.js`, `modules/journey/index.mjs`, `modules/journey/service.mjs`, `server/app.mjs`, `server/modules/journey/*`, `server/shared/transport.mjs`, `scripts/contracts.mjs`, `scripts/response-contracts.mjs`, `web/assets.mjs`, `validation/native/harness.cjs`, `vercel.json` and migration lists. Do not discard another workstream's route or flag when resolving conflicts.
- New source module follows repository/service/routes/index boundaries. Existing browser service-worker asset list includes the public country lookup, which contains no account information.

## Evidence and remaining acceptance

- `node --test validation/db-protection/elevation-dashboard.test.mjs validation/native/elevation-dashboard.test.cjs`: **5/5 pass**. Temporary PGlite executed the actual schema and API routes, including canonical ISO rejection, owner-only profile/Clerk calls through a simulated provider, blank-name repair, directory fallback permission, explicit update and null clear, provider-outage retry, unrelated settings, actual check-in save creating an inbox item, real database care/partner state, pagination, mark read/unread/all, second-account isolation, expired shares disappearing and profile erasure cascading. React Native JSX harness drove the actual App entry point, unread badge and destination actions, exact font ratio on 320/390/600 widths and country selector search/update/clear.
- Regression suites `validation/native/{today,profile,phase1,production-entry}.test.cjs`: **37/37 pass**. Architecture/profile/release/transport targeted suite **18/18 pass** after wiring new route/static assets.
- Not verified against the real Clerk instance or actual Cockpit/Neon production data (deliberately did not touch live members). Provider adapter exercised with fake but faithful Clerk calls; actual isolated Clerk account plus staging Cockpit confirmation remains a rollout acceptance gate.
- Renderer tests are not pixel screenshots or OS device testing. User will physically test; integrated candidate must still visually compare representative folds and verify notifications and editor with real signed-in staging sessions, including account switching, permission denied (in-app inbox independent of OS push), offline/reconnect, provider failure and restart. No production release or Expo APK was initiated by this workstream.
