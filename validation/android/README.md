# Promises Android sign-in smoke test

This driver verifies the public entry screens on a fresh installation. Promises now requires an account. The former guest check-in, prayer, settings and voice sequences no longer apply. A successful run ends at **Welcome back** with blank fields. It does not establish that a member can sign in or that the production service is working.

## Prepare the emulator

Use a dedicated, unlocked API 35 x86_64 emulator with an English UI, stock keyboard, default font scale and a tall portrait display such as 1080 × 2400 at 420 dpi. Both forms must fit on the display. Use a new emulator with no saved app data, accounts, autofill entries, other running apps or notifications. Screenshots include system UI. Leave microphone permission ungranted.

Install the non-debuggable release APK separately. It must support x86_64. The driver checks emulator properties, release flags, the microphone permission, the foreground package and uninterrupted process lifetime. It neither installs nor resets the app. Verify signing, version and environment separately.

Use Python 3.9+ and Android platform tools on PATH. Choose one command per fresh emulator, from the repository root, with a new or empty output directory.

| Run | Expected PNGs | What it checks |
| --- | ---: | --- |
| Core | 6 | The three introductions, sign-in, account creation and Android Back to sign-in |
| Extended | 10 | Core plus Back through all three introductions and Skip to sign-in |
| Navigation | 16 | Extended plus the registration form’s Sign in link, header Back, Android Back from login and a return through the last introduction |

```sh
python3 validation/android/smoke.py --serial emulator-5554 --output artifacts/android-smoke
python3 validation/android/smoke.py --serial emulator-5554 --output artifacts/android-extended --extended
python3 validation/android/smoke.py --serial emulator-5554 --output artifacts/android-navigation --extended --navigation
```

The driver checks that Google and email are available and that the creation form states the 16-year minimum age. It opens only blank forms and uses navigation controls. It never types, submits credentials, requests a code, starts Google sign-in, accepts consent, changes permissions or writes member data. Normal app startup may contact the configured services.

## Read the result

Only `passed: true` in `summary.json` indicates a complete run. Its `scope` is `signed-out-entry`. Review the numbered screenshots for clipping, alignment, contrast and clear navigation. Extended runs save the six core checkpoints and `corePassed: true` before continuing. An interrupted run may leave `extended` at `running`.

Failures exit nonzero. The output retains verified checkpoints and a sanitized summary. Unexpected guest controls, member content, populated or password fields, a visible keyboard, a change of foreground app or a process restart block further capture. The driver checks the screen again before saving each PNG. UI trees, field values and crash details stay out of the logs and artifacts. Discard any run made on a populated emulator.

## Check the driver without a device

```sh
python -m unittest discover -s validation/android -p 'test_smoke.py'
```

These unit tests use synthetic Android UI trees and simulated ADB responses. They do not install or exercise an APK.

## Verify member journeys separately

Use Node 24 and the [native component tests](../native/README.md) with synthetic Clerk sessions. The suite covers profile setup and consent, typed and manual check-ins, edited prayers and reflections, media and Scripture continuity, voice fallback, member settings, account isolation, offline drafts and session recovery.

```sh
npm ci --prefix validation/native
node --test validation/native/*.test.cjs
```

Follow the [release checklist](../TESTING.md) for real authentication, signed-device checks and visual review. Keep account data and verification codes out of shared smoke-test artifacts.
