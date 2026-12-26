# Promises Build 24 — revision-controlled elevation, candidate handover

**26 December 2026.** User-approved scope: revised screen plan, all six prayer-support steps, subtle preserved-pattern splash, no AI work, user physical sign-off remains separate. Public Build 23 stays live. No API, server, site, DB, modules, production environment or current APK manifest changes were made.

## Exact binary source
- Repository branch `feature/promises-build24-20261226`. Candidate code **55024f6002f3e539f438026b29fe09706c049885** / tree **85db95aeb7ae248a81c0866c962b4aeefb1bf544**. Local tree equality verified when writing commit via GitHub.
- Expo internal Android build **8ce2d07d-d620-4b5a-a826-2ddbe9eb9430**, profile `refinement-device`, exact SHA above, queued 10:27:55 UTC. Build metadata subsequently confirmed FINISHED; actual APK verified below. Run `scripts/verify-build24-candidate.mjs` on actual finished metadata and trusted apksig before handoff. The gate requires the original signer, exact package/code and isolated test endpoint. **Do not install this testing-connected APK over everyday production without an isolated test device/account.**
- New flag `EXPO_PUBLIC_PROMISES_REFINEMENT_V4` is enabled only in candidate profile. Production refinement profile explicitly requires separate Build24 approval. Build 23 previous profile stays code 23, V4 app config resolves code 24. Website current pointer is still 23; no public APK promotion or app-store submission.
- Fix-forward rollback: old V3 UI flags-off behavior remains testable, old binary and website still available. Android does not reliably downgrade in-place; if later required, create verified higher-version rollback/fix-forward, preserving original signer and storage.

## Scope completed in source
| Phase | Source and acceptance evidence |
|---|---|
| 0–1: baseline/shared navigation | Exact release checkout, explicit source and route regression audit; complete 251-export inventory; header/local/hardware Back, scoped child IDs, draft/write guards for invite/widget deep links, role-specific local navigation. |
| 2: check-in & prayer | One Back arrow, card, editable own words/another prayer/action menu, Write note/Wallpaper, visible Finish button with large text, separate reflection/save; no premature writes; twelve feeling paths tested, same selected mood, scripture/prayer, exact once save. |
| 3: faith, decision and prayer support | [CARE-AND-FAITH.md](CARE-AND-FAITH.md); six gated mounted scenarios include all six support steps, 20/100-entry bounds, consent, real attached passage/linked private note and return, first and renewed commitment, minister receipt. |
| 4: Journey/Bible | [JOURNEY.md](JOURNEY.md), [BIBLE.md](BIBLE.md); grouped secondary rows, bounded prayer lists, focused forms and scoped share/revoke, actual 7/30 history and partial states, private storage retry, exact scoped back; library filters, all four licensed offline packs, 100-mark capacity and exact verse. |
| 5: Today, inbox, Quiet Time | [TODAY-AND-STAFF.md](TODAY-AND-STAFF.md); discoverable original dashboard shortcuts/Personal Promise, unchanged 84 authored reflections and IDs, private votes, compact devotional, notification and unified reminder controls. |
| 6: Gatherings & music | [PHASE6-GATHERINGS.md](PHASE6-GATHERINGS.md); focused role-aware people/invite/scripture/audio panels, real report review, original compact gate-off path, stable admitted audio/role safety, existing card/wallpaper retained. No new music content. |
| 7: settings/auth/offline and splash | [phase7-splash.md](phase7-splash.md); original three plain palettes with subtle patterns, native splash retains logo/colors, settings group, private auth/device lock retained, country/first-name and local cached drafts unchanged. Native focus/OS permission behavior still needs handset. |
| 8: staff + integrated | 13 staff design exports compared to actual role-scoped console, no invented sample/finance data; full restricted PostgreSQL and mounted integration tests. No backend delta; existing stage server still exact released Build23. |

## Verification (do not overstate)
- Baseline prior source read and full rerun: 753 main passes + 3 historical missing-object failures recovered after fetching exact prior commit objects; 46 DB passes plus 3 historical missing-object failures recovered; one optional APK skipped. All baseline assertions passed after checkout recovery.
- Exact candidate integrated full run: **797 main test outcomes; 796 passed, 0 failed, 1 skipped** (optional artifact) + **49/49 restricted DB** = **845 passes**. Site TypeScript check passed. Additional twelve feeling variants (13 new subtest/parent outcomes) passed in separate mounted rerun, three earlier check-in cases also passed (16/16 total in that file). These are code/test harness/actual local database and relay tests, not physical device checks.
- Actual Expo/Metro Android JS export succeeded using the isolated profile with synthetic test configuration, 21 MB bundle. Last footer-only fix verified 3/3 mounted and browser render; full integrated suite rerun after final source commit as above.
- Actual staging URL `https://ignite-promises-testing.vercel.app` checked live: READY deployment dpl_FcscTXuAXiEMiPG9RjbAPWzag1Rf, project exact isolated test, source 5b5a4ce. Candidate diff from this source has **zero** API/server/db/modules/site files changed. `/v1/config` and public Faith return 200; unauthenticated Today, Prayer Board, staff and feedback return 401. Production public config and faith return 200, protected routes 401. No production write. Prior genuine **17 member / 12 staff** hosted role QA for the identical server source remains prior evidence; this candidate's new mobile navigation was exercised with mounted fixtures, not a newly authenticated native-hosted device session.
- 251 supplied Figma exports rendered into 13 contact sheets and visually inspected (including six legacy subscriptions excluded; the routing map reviewed, guest-auth/paid/AI differences deliberately do not override current product policy). [Screen inventory](FIGMA-SCREEN-INVENTORY.csv). This is original reference inspection, not 250 candidate native screen signoffs.
- 41 actual-source synthetic browser-adapted screenshots, 2 comparative sheets, 390dp/320dp with simulated 1.5x text. Actual mounted host tree recorded from both versions, rendered through React Native Web, fonts/SVG retained. [Prayer/care preview](visual/prayer-and-care.jpg), [Today/rhythm preview](visual/today-and-rhythm.jpg). [Native asset before/after](splash-native-asset-before-after.png) is composite artwork, not actual APK screenshot. Identified and corrected narrow devotional media sizing and visible Finish prayer footer; scrolled 320 large text showed Write a note + Finish visible. Full 10-page PDF delivered privately in chat. No real account data, protected audio, keys or credentials in this note.
- **Remaining gates:** native-device visual/multi-device audible output and upgrade-from-installed Build23 with intact data not yet performed (no local native emulator, cloud simulator billed; user retains physical acceptance); no fresh hosted mobile-device role pass. NKJV still requires actual publisher entitlement (offline BSB/WEB/LSV/FBV preserved). No AI changes.

## Next action
Candidate APK has passed independent verification; see exact evidence below. Report artifact SHA256/bytes + exact code/source and acceptance distinctions. If build fails, diagnose on Expo and correct only isolated candidate configuration; no key rotation/paid plan change. Public production promotion remains blocked until explicit user approval after signed candidate, physical and native upgrade checks.

## Signed internal candidate verified — 10:42 UTC

{
  "status": "verified-testing-only",
  "expoBuildId": "8ce2d07d-d620-4b5a-a826-2ddbe9eb9430",
  "source": "55024f6002f3e539f438026b29fe09706c049885",
  "profile": "refinement-device",
  "versionCode": 24,
  "versionName": "1.0.0",
  "package": "com.onenetservers.ignitepromises",
  "bytes": 155059711,
  "sha256": "da57954b5a6d9ff072a34a7ad8cd45f126cd72f7695387a650923a65d7cbd110",
  "signer": "1d48d150f2ad43fddf2207b4e0140bdf725b45b8a9b292ab365dbec52db753f3",
  "actualManifest": {
    "package": "com.onenetservers.ignitepromises",
    "versionCode": 24,
    "versionName": "1.0.0",
    "debuggable": false,
    "native": true
  },
  "artifactURL": "https://expo.dev/artifacts/eas/e14tz14Xf1IfBcd_u4pux6PBkexfC2iLFmlVlkqftyg.apk",
  "signatureVerified": true,
  "websiteActivated": false
}

Actual downloadable APK was fetched from Expo, not merely metadata. APK signature verified with official Google Maven apksig 8.10.1 using single certificate and v2/v3 scheme; certificate matches Build23. Manifest package/version/debuggable/native values verified by the existing parsed manifest tool, 84 native library entries, actual Hermes bundle checks passed for testing host, Finish prayer, Prayer options, My default Bible, Prayer support, Journey highlights. Exact-source Android Metro export also succeeded: 20,581,123 bytes with all six markers. 845 integrated passes plus 13 additional twelve-feeling outcomes, total 858 distinct test outcomes passed, zero failures (one previous optional artifact check skipped; exact new signed APK independently verified). Production/site current pointer and live Build23 unchanged. No physical-device installed-upgrade test, native render or multi-device audible live test claimed. Stage-connected artifact is only for an isolated test device/account, not the everyday production installation. Candidate is ready for that testing; require explicit release authorization and device acceptance before production publication.
