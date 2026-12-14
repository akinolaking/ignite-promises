# Promises release verification • 14 December 2026

## Production test release

### Platform-specific UI verification

- Open a fresh browser at the app root, the website check-in link and a Live invitation. Verify the first usable screen, keyboard focus, Back and recovery after a reload. The explicit web welcome URL is a static help page.
- Check desktop side navigation and separate main and supporting panels. At narrow widths, check the browser top navigation, forms, touch targets and browser handoff from a Live invitation. Compare Today, Journey, Listen, You, the reading and the account consent.
- The installed app has its own three-scene first-use guide, system Back, a native tab bar and separate voice and typing controls. Test text scaling, TalkBack, VoiceOver, app links, keyboard, audio routes and unsaved changes on signed builds.
- Use the [mobile navigation map](https://www.figma.com/design/Y0Rl7TjRrcdGFsYFfmBYRB/Promises-%C2%B7-Personal-companion?node-id=31-3379) to compare the menu and return paths. The native main sections read Today, Journey, Listen and You. Each must expose one selected tab. Use `validation/android/smoke.py --extended --navigation` to add checks for the four menu destinations and both Back controls after the existing guest flow.
- Rehearse four signed-in cases on a phone. Return from a Live check-in to the same admitted room, reject an invite and keep a draft, accept an invite and reopen the saved Journey, and return from care review to the same message with consent unchecked. In Card Studio, compare the on-screen and system Back controls during capture and after sharing opens.
- Run [Firebase Test Lab](firebase/README.md) with a separate testing APK and Spark test project for a physical Android smoke test. Continue to use the emulator driver for deterministic journeys and build-to-build upgrade checks. Record OS, device, source revision, APK digest and test matrix result.
- Check the native Console with synthetic accounts before physical-device sign-off. Cover host list loading, empty, retry and denied access, co-host revocation, consent recovery, protected ministry replies, billing refresh and partner recovery. Use `node --test validation/native/*.test.cjs`.
- For phone-hosted Live, run the authenticated relay tests and `node services/live-relay/check-capacity.mjs --phone` with FFmpeg installed. Check permission denial and retry, stop on background, role loss, bounded upload and continued access for each admitted listener. The [relay instructions](../services/live-relay/README.md) describe the opt-in deployment and its separate encoder and listener limits.

- The [public website](https://mypromises.xyz), [member app](https://app.mypromises.xyz), [Live](https://live.mypromises.xyz), [Console](https://console.mypromises.xyz) and [Cockpit](https://cockpit.mypromises.xyz) share the [versioned API](https://api.mypromises.xyz/openapi.json). The member app uses production Clerk.
- [Android build 6](https://expo.dev/accounts/onenet-servers/projects/promises/builds/3e18eb65-5973-40d7-82b7-15dd78ddabd0) is version 1.0.0, Android version code 6, from [4fb806a](https://github.com/akinolaking/ignite-promises/commit/4fb806a4d79aa4cba8d6e62eb45a2b9b5588745e). It uses the `release-apk` profile, Production environment and the OneNet Servers / Promises Expo project.
- The [build 6 emulator run](https://github.com/akinolaking/ignite-promises/actions/runs/49333715530) matched the registered signing fingerprint, passed 19 guest checkpoints, verified the Live app-link domain and upgraded an empty Android 15 profile from 5 to 6. The APK SHA-256 is `d5f5d0fd03e92c4ee54386c23040b9d8a02cd7e006d12c1a4e4dda60279a7970`. This is the earlier interface. It does not prove physical-device or populated-account upgrades.
- The [platform-specific UI revision](https://github.com/akinolaking/ignite-promises/commit/1204e8751e4af2d894240a610248d9b9722505cb) passed [web and native CI](https://github.com/akinolaking/ignite-promises/actions/runs/49334418814) and is deployed to [the testing site](https://ignite-promises-testing.vercel.app/Promises.html). The [new signed Android request](https://expo.dev/accounts/onenet-servers/projects/promises/builds/cbec5a5e-b65e-41be-89b7-5a6850b267a9) was queued using the same source revision. Verify its own install and upgrade before distribution.
- [Android smoke test](android/README.md) covers synthetic guest use. Use the physical-device checklist below for final acceptance. Do not treat the earlier test database, demo accounts or simulator as evidence of a production user session.
- Compare generated prayers against the [browser filter](../training/prayer/README.md) offline. Never commit private evaluation outputs or include them in public CI.

## Archived development build

- [Web preview](https://ignite-promises-ktl4g1kmw-akinolakings-projects.vercel.app/Promises.html) requires access to the Vercel project.
- [Android build](https://expo.dev/accounts/onenet-servers/projects/promises/builds/a526f2be-38cb-40bd-8893-a556b7942077) and [iOS simulator build](https://expo.dev/accounts/onenet-servers/projects/promises/builds/9f421e4b-0bc4-451f-96d9-3d03a4b8bb11) use [daba504](https://github.com/akinolaking/ignite-promises/commit/daba504984ae00893e661018f154dc931cc9f1b8). The Expo project directory is `mobile`. Use the `testing` profile and Preview environment with store submission turned off.
- The [testing backend](https://ignite-promises-testing.vercel.app) serves the API for Expo. The [web and API revision](https://github.com/akinolaking/ignite-promises/commit/c664cddb146589f1e5846aaa11af50c7d359dd67) includes the protected-preview and plan refresh changes.
- The web preview and native testing API use the same Clerk development instance and Neon database. For testing, use synthetic entries and Clerk test accounts. Do not promote the development settings to the public app.

## Download verification

Both EAS jobs succeeded for version 1.0.0 (1). Android took 14 minutes 11 seconds and the iOS simulator took 4 minutes 47 seconds. Download artifacts from the linked build pages before Expo’s retention period expires.

The [Android APK](https://expo.dev/accounts/onenet-servers/projects/promises/builds/a526f2be-38cb-40bd-8893-a556b7942077) passed ZIP integrity checks. The parsed manifest identifies `com.onenetservers.ignitepromises` with recording permission. The APK contains v2 signing metadata, native Whisper libraries, Ignite Live, the testing API origin and the Clerk publishable key matching that API. SHA-256 is `a5196741bcaf5b97f0b303247391c41bbe87b7f9010cd11daf9eb4a928d2d023`.

The [iOS simulator archive](https://expo.dev/accounts/onenet-servers/projects/promises/builds/9f421e4b-0bc4-451f-96d9-3d03a4b8bb11) contains Promises 1.0.0 for iPhoneSimulator, package `com.onenetservers.ignitepromises`, an `ignitepromises` callback URL, microphone permission text, the testing API origin, the matching Clerk development publishable key and Ignite Live. SHA-256 is `b675094f1275244c0c70218f88309e0eb397ae504d9ce7865a9d1fca2ff28966`.

## Results

| Check | Evidence |
| --- | --- |
| Web and backend | 54 automated tests passed with `npm test`. |
| Native user journeys | Six [React Native checks](native/README.md) cover guest and signed-in screens, access refresh, suspension, and a host plus three guests. Platform APIs and Clerk are mocked. The room test uses the actual API with PGlite. |
| Deployed accounts | An isolated development session wrote and read a test profile and entry through the mobile API. Suspending the test account blocked the old session with HTTP 403. Restoring access allowed a refresh. Temporary records and the account were deleted. |
| Billing | The browser sign-up and Promises Plus checkout used Clerk development mode and its built-in test card at USD 2.99/month. Clerk reported an active plan. The web app displayed active access, Manage subscription and Tap to speak. |
| Neon | The four application tables have row-level security enabled. Database owner writes, reads, removal and cascade cleanup passed. Access to personal records is scoped by the API using Clerk. |
| Ignite Live | The deployed API created a room, accepted three simulated guest responses, suppressed small theme counts, revealed the theme at three, hid it after withdrawal and closed the room. |
| Scripture | All 24 catalogue references returned matching IDs and non-empty text through YouVersion Bible 206. |
| Music | Spotify issued access tokens. Search and direct track lookup returned HTTP 403 with a Premium activation message. The server preserved the chosen songs and outbound links. A mocked regression test verifies recovery on the next successful search. |
| Feeling cards | On [84 synthetic examples](README.md) held out from training, the intended feeling came first in 71 cases on the small local ranker and 78 on the web ranker with frozen MiniLM. |
| Voice | The [Whisper smoke test](voice/README.md) used 36 synthetic clips and three voices. There were 33 exact transcripts and 36 first-choice matches. No private recordings were used. |

## On-device checks still needed

Test installation, cold startup, Clerk browser return, permission refusal, background cancellation, offline restart, microphone capture, voice transcription across accents, sharing and sign-out on physical hardware. Use a separately signed iOS build for a physical iPhone. The test checkout belongs to the web app. Verify native subscription refresh after purchase and cancellation.
