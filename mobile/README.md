# Promises for iOS and Android

[Promises App / Promises](https://expo.dev/accounts/promises-app/projects/promises) is linked through the EAS project ID in app.json. Use this repository’s feature branch, with mobile as the Expo project directory. Include [the shared modules](../modules/) in the checkout and build archive. Mobile and web use the same public entry points for feeling suggestions, recommendations, cards and Journey.

## Development

Use current Node 24, npm, and the iOS or Android toolchain. In mobile, run `npm ci` and `npm run check` to check both platform bundles. Use an installed native development build. Promises requires its own authentication callback scheme and native Whisper library. Expo Go displays **Sign-in is unavailable**.

1. Sign in to the shared Expo workspace and pull the development environment with `npx eas-cli@latest env:pull --environment development`. Keep the local environment file out of Git. Set `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` to the test deployment’s publishable key and `EXPO_PUBLIC_API_URL` to the matching HTTPS development backend before starting the app. Missing settings block entry.
2. Run `npm run android` with an Android SDK or `npm run ios` on a Mac with Xcode. Alternatively, use EAS Build with the development profile and the platform’s signing credentials. When the development build is installed, use `npm start` to run Metro.
3. Sign in from the welcome flow with a Clerk test user. On the matching test service, provision Pro using a verified subscription or an approved test entitlement. Refresh access under You → Account settings → Plan and billing. Both typed and manual check-ins remain available without a subscription. Voice and the larger journal require server-confirmed access. The native app contains no payment secrets or in-app checkout. Store purchases and restore still require separate Apple and Google billing integrations.
4. Verify cloud sync and provider lookup against [the matching test service](../db/README.md). Keep production endpoints and secret credentials out of development builds.

## Internal testing

In [Expo Builds](https://expo.dev/accounts/promises-app/projects/promises/builds), choose Build from GitHub and set the base directory to `mobile`. Select the verified commit of the mobile candidate after it has been pushed. The earlier Phase 2 branch and internal build 8 predate these screens. Keep store submission off for acceptance testing. Select Preview for the test builds and configure `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` for the test account.

| EAS profile | Android | iOS | Backend |
| --- | --- | --- | --- |
| `testing` | Internal APK with `withoutCredentials` | Simulator | Testing |
| `release-apk` | Signed direct APK | Not used | Production |
| `device` | Signed APK | Ad hoc internal distribution | Testing |
| `production` | Store bundle | Store build for TestFlight | Production |

The device profile requires signing credentials. Register each iPhone in the ad hoc provisioning profile before building. The device hook rejects a missing test publishable key or an API origin other than `https://ignite-promises-testing.vercel.app`. Ensure this backend serves the same branch with the consent, member, billing and Live database migrations before distributing links. Run a sign-in and save/read-back test with synthetic entries on both devices. A successful JavaScript export only verifies compilation.

Use the [emulator driver](../validation/android/README.md) to check the introductions, blank sign-in and creation forms, and Back navigation. The [Firebase runner](../validation/firebase/README.md) accepts only a non-debuggable testing APK on the isolated QA backend. Both checks stop before authentication. Run `node --test validation/native/*.test.cjs` from the repository root after installing [the native test dependencies](../validation/native/README.md) for simulated signed-in coverage. Verify actual provider callbacks on an installed build with an authorized test account.

## Production

The production EAS profile uses `https://api.mypromises.xyz`. Set `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` in the Expo production environment to the publishable key for `clerk.mypromises.xyz`. Keep server credentials out of Expo. The production EAS pre-install hook stops the build if the channel, API or key is wrong. The app also disables account and cloud access when the production configuration fails validation. Run `npm test` to exercise these checks.

The host shares `https://live.mypromises.xyz/j/ABC123` from a running production session. A participant can paste the link into the app’s session code field and tap Join session. The browser’s Open in the app action uses `ignitepromises://live/ABC123` to prefill the room code. A signed-out member must authenticate and complete any required setup before the join form opens. Joining still requires an explicit tap. The URL carries the room code only.

Android App Links and iOS Universal Links are scoped to `/j/` on the Live domain for production and the designated testing host for QA. For Play distribution, set the Play app signing fingerprint in `ANDROID_APP_LINK_SHA256`. For iOS, enable Associated Domains for the app’s provisioning, then set `PROMISES_IOS_APP_ID` on each corresponding Vercel project to its actual application identifier prefix and bundle identifier, for example `TEAM123456.com.onenetservers.ignitepromises`. The build publishes `/.well-known/apple-app-site-association` with the scoped invitation rule. Verify that the chosen host serves the file as JSON over HTTPS without redirects, and confirm that the signed device opens the intended join form. See [Expo Universal Links](https://docs.expo.dev/linking/ios-universal-links/).

Host Studio operates in the app. A host can use the phone microphone when the [owned relay](../services/live-relay/README.md) is enabled. Browser-only WebRTC sources retain the trusted web fallback for listeners. Verify the website, hosted Clerk callback, room creation and signed-in participant admission before distributing builds.

## Behaviour

The first visit has three introduction screens. Swipe or tap **Next** through the sequence, or select **Skip** to reach sign-in. Returning signed-out users go directly to **Welcome back**. Sign in with Google or a Clerk email code. **Create an account** opens registration. From registration, **Back** returns to sign-in. From sign-in, **Back** returns to the last introduction.

New members provide their age in years (16–120), first name and gender, with an option to withhold gender. They review the terms and privacy notice before completing setup. Training consent defaults off. A verified save and readback precede member access. If account verification fails, the app keeps member screens closed and offers **Try again** or **Sign out**. A signed-out user cannot open the dashboard, check in or enter a Live session.

Today offers five quick check-ins, a fuller check-in, a verse for first-time users and a seven- or thirty-day recap for returning users. Bible, Journey and You are the other primary tabs. Reminders are silent, local and opt-in. A device lock uses phone authentication. Account settings shows Mobile Console only when the service grants an eligible workspace. The service enforces authorisation and two-step verification on protected actions. A ministry application grants no staff access.

The bundled notices still describe the invited pilot. Review and version the member terms and all matching server notices before public release. The local tests use synthetic identities. They do not establish live provider access or independent safeguarding approval.

Free allows 140 visible characters per journal entry and the latest 30 days. Pro permits 2,000 characters, local text search, a year filter, paged history, recaps covering seven days, 30 days or the year to date, a trusted prayer partner and Ghost Mode. A downgrade preserves longer writing as read-only. Export requires a deliberate action and uses the native share sheet. Partner invitations expire after 24 hours. Sharing a feeling or notifying a partner of Ghost Mode requires confirmation.

The selected reading remains clearly marked with its own edition. Pro members can open the complete WEB chapter in the app. The five version choices open KJV, NKJV, AMP, TPT or NIV on Bible.com and persist the preference for synced members. An unavailable TPT passage prompts a different choice. Guided prayers use biblical patterns and local context tagging. Members can edit the prayer and save it with the translation choice and selected feelings. Use **Build my queue** to assemble up to 15 minutes of suggested tracks with verified durations when Spotify metadata is available. Each track opens separately in Spotify. Promises does not control Spotify playback. External recordings are for personal listening. Live sharing has separate source and permission checks. No prayer language model or generated AI summary is bundled.

The [check-in module](../modules/checkin/index.mjs) uses a trained lexical classifier and negation handling. It can suggest up to four feelings offline. Choose “None of these fit” for all 12 choices and an optional label in your own words. Select up to four feelings. The last choice leads the reading. The larger MiniLM reranker is currently web-only. A new check-in can use saved history to choose the reading. Reopening a saved check-in restores its Scripture reference, prayer and associated song. Opening a daily verse does not assign a feeling or save a day. Each check-in can be saved separately from a typed reflection. Private voice check-in audio and draft transcripts stay on the device.

Offline access starts within a verified session. A disconnected member can use the local feeling picker and bundled readings and prayers. To keep one unsynced draft, enable **You → Account settings → Storage and offline use → Keep drafts offline** when available. Select **Keep offline draft** while disconnected. Reconnect and choose **Sync offline draft** to save it to Journey. A conflict preserves the draft for review and leaves the saved day intact. Closing the app, losing the session or switching accounts clears the in-memory draft. A cold start requires account verification. Live and Spotify require connectivity.

The first voice request downloads a 32 MB quantized English [Whisper model](https://huggingface.co/ggerganov/whisper.cpp/blob/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-tiny.en-q5_1.bin). The app checks the size and SHA-256 of the stored file before use, then runs local inference through whisper.rn. You can remove the files under You → Account settings → Storage and offline use → Offline files. Microphone input stays in memory. Speak for up to one minute, tap Finish and edit the transcript. Cancelling or backgrounding the app stops the session.

## Before distribution

- The Clerk development callback is `ignitepromises://auth-callback`, used by the hosted flow with PKCE. The Expo development and preview environments use `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY`. Only a Clerk publishable key is appropriate here.
- The proposed iOS bundle identifier and Android package are `com.onenetservers.ignitepromises`. Confirm both before reserving store identities. Use the actual Apple Team ID and signing certificate fingerprints when registering release builds in Clerk.
- Verify sign-in, return to app, account isolation, cold-start downloads, permission denial, silent input, background cancellation, voice on multiple accents, native PNG sharing, signed-out invitation handling and offline draft recovery on real iOS and Android devices. Review the model licence, translated verse attribution and music permissions before launch.
- The [test report](../validation/TESTING.md) links to the native builds. Neither target has been submitted to an app store.


## Optional prayer model

The mobile app installs before the optional prayer model. No prayer model has been approved or enabled. The [release pin](modelPack.mjs) stays null, so the management screen makes no model request. Guided prayers work independently.

For a future release, review the model and test the runtime on physical devices. Use the [offline packager](../training/prayer/manifest.mjs) with the approved artifact and its independently checked SHA-256. Pin its six output fields in a signed app release. Never get the pin from a remote API, member input or an environment variable. The app rejects changes to the version, byte counts, digest, schema, architecture and immutable HTTPS locations. The candidate adapter alone cannot be installed. A compatible native inference engine and quality approval are still required.

The host must serve the exact manifest with a Content-Length and the model with byte ranges, identity encoding, 206 responses and exact Content-Range values. Redirects are rejected. The download starts only on request and defaults to Wi-Fi. Mobile data requires confirmation. Leaving the page, backgrounding the app or losing the allowed network pauses the transfer. Resume uses the stored prefix. The app checks size and reads the entire file in 256 KiB chunks for SHA-256 verification before promoting it. Device storage pressure may evict this cache. To remove a partial or installed file, open You → Account settings → Storage and offline use → Offline files.

Run `node --test validation/native/model-pack.test.cjs` from the project root after installing validation dependencies. These tests use synthetic streams and files. They cannot certify device throughput, native execution or content quality.

### Battle Today candidate
New Expo project ID: `94c80ffc-3182-4882-9123-3f6d691dc50e`. The prior application identifiers are unchanged. Before a production build, transfer the existing signing credentials and verify environment bindings, remote version counters, Clerk redirect configuration, and store identity. Never regenerate release signing keys for the installed application. Test with an isolated backend/identity project after the Today migration and seeded approved test content.
