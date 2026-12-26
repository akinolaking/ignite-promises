# Phase 7 and splash refinement — isolated candidate handoff

## Scope

- Reviewed the supplied splash, profile/effective values, account sheet, reading preferences, first profile/sign-in, app lock, protected return, and storage designs. The older design includes guest entry and Pro billing; neither was restored. Build23 actual sign-in/age/consent/session boundaries remain authoritative.
- **Native splash:** the existing blue (#4148E8) and original white sun artwork are unchanged. Three faint concentric halos added to a separate transparent 1024px launch asset. Exact comparison confirms every nontransparent source logo pixel is identical, with the only added pixels being halo strokes. Expo SDK 58 config resolves the static asset at 200dp, in contain mode, without changing package/version/signer. Android 12+ bounds system splash artwork to a centered icon: this is intentionally a quiet halo, not an unsupported full-screen native background.
- **Introduction and bootstrap:** repeat the same low-opacity circular motif unobtrusively in the three existing blue/white/navy pages; hide geometry from accessibility and touch surfaces. Keep all existing headline/body copy, palette, routes, manual progression, skip and sign-in. At the two later stages V4 exposes a single visible arrow with accessible "Back". Reusable static SplashFrame for parent App bootstrap; delay/retry/auth policy belongs to App and is unchanged.
- **Account settings:** V4 feature flag groups existing destinations as preferences, prayer/faith, account/privacy, app support, serve/host and session. Keep each prior capability and its role/permission/availability checks; free accounts never see paid plan. Label existing recipient-scoped care requests 'My care requests' rather than mixing pastoral support into app feedback. Keep 'Send feedback' independently discoverable and controlled by its existing flag.
- **Profile:** V4 protects unsaved draft when leaving via header or Android Back, supports discard and keep editing, never writes before explicit verified save, and preserves owner-keyed cancellation and country capability. Country modal mounts only while open, avoiding hidden list/back interception. No new profile service or schema.
- **Privacy/lock:** V4 uses a calm tint and centered status/lock motif, with confirmed policy unchanged. App-switcher protection, pending state, retry/cancel, explicit OS permission and sign-out remain in the existing controller; no fake biometric state.
- **Offline files:** V4 shows known local voice-file status (saved/partial/not downloaded/storage unavailable), and measured local byte count only when known. Prayer-pack gate, removal confirmations, Wi-Fi and validation remain. No fake aggregate cache numbers, broad file deletion, new AI, or unsupported download feature.
- V4 JavaScript changes use EXPO_PUBLIC_PROMISES_REFINEMENT_V4. System native splash artwork is a static configuration asset; app icon, name and colors are untouched.

![Native asset comparison: left existing mark; right same mark with subtle rings](splash-native-asset-before-after.png)

**Visual evidence scope:** comparison composites actual existing/candidate artwork onto the launch background at 200dp/402×874. It is a deterministic native-asset preview, not an Android screenshot. No physical handset, real native sign-in or production deployment performed in this isolated workstream. The parent integrates and verifies actual APK/preview and launch gate.

## Regression checks

Targeted real mounted JSX harness and existing local transport/storage logic:

`node --test --test-concurrency=4 validation/native/{build24-settings,arrival,profile,production-entry,device-gate,offline,model-pack,notices,account-home,elevation-dashboard}.test.cjs`

**101 passed, 0 failed, 0 skipped.** This includes five added V4 tests: narrow/large-text introduction with no authentication bypass, static bootstrap, grouped settings and local offline status, profile keep/edit/discard and verified persistence, and actual lock controller with background/failed biometric/verified recovery. Existing provider and native-OS responses are mocked by the harness; no claim of external provider or physical biometric testing.

The Expo configuration resolver confirmed SDK 58 and the expected splash options (the versionCode remained 23 in this pre-integration branch). Pixel-level check confirmed the existing sun remains intact. No auth/account/API changes.

## Root integration

Parent must import/use SplashFrame in App only while existing initialization waits, behind the refinement flag; do not introduce a delay or bypass current retry/consent/identity logic. Keep the existing wordmark-only signed-in privacy-notice loading screen. The App-owned Reading and display/storage wrappers still require duplicate-action removal and local back handling: retain every prior destructive operation at an intentional scoped location; never remove pause/delete/export/clear history from the member UI. Parent owns the release version-code/manifest changes, candidate full suite, Figma all-screen mapping, staged authenticated flows and actual APK.
