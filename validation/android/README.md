# Promises guest smoke test

Run on a dedicated, unlocked, newly created API 35 x86_64 emulator with an English UI, stock keyboard, no accounts, no saved app data and no other apps or notifications. Use a tall portrait display (1080 × 2400 at 420 dpi or equivalent) to see four feeling cards together. Leave the microphone permission ungranted. The runner checks its state and never changes permissions. Allow up to six minutes for a cold startup and UI automation. Use Python 3.9+ and Android platform tools on PATH.

Install the non-debuggable production APK separately. The APK needs x86_64 support. The script verifies package, emulator properties, release flags and uninterrupted process lifetime. It cannot certify signing, build environment or provider configuration. It neither resets the app nor installs software. Start each run with a fresh emulator and a new output directory.

Run from the repository root.

    python3 validation/android/smoke.py --serial emulator-5554 --output artifacts/android-smoke

The driver checks all three introduction labels, enters sign-in, chooses **Continue as guest** and opens the empty Journey from the dashboard. From the Today tab, the guest selects **Check in** and **Type it out**, enters “I am very worried”, chooses Worried and opens Psalm 46:1 and a guided prayer. Android Back twice must restore the four choices and original text. A local reading fallback can satisfy this check. No sequence signs in, accepts consent, deletes data, submits a report, plays music or starts recording. The app may perform normal public lookups.

A successful run yields ten numbered PNGs and summary.json. Failures exit nonzero and retain only already verified checkpoints and a sanitized summary. Screen trees are transient, and crash details stay out of the artifacts. Use a disposable emulator because screenshots include system UI. Inspect the images for clipping and contrast separately.

## Optional guest editor, Journey and settings

Choose the extended run at launch on the fresh emulator. Allow an additional five minutes.

    python3 validation/android/smoke.py --serial emulator-5554 --output artifacts/android-extended --extended

The first ten steps run unchanged. The runner then cancels the prayer editor, reopens it, enters synthetic text, uses Back, chooses Keep editing and applies the edited prayer. It writes a short sample reflection, verifies the 140-character counter, saves to guest memory and reopens both items from the first Journey view. It returns through Today to the guest account, changes the weekly goal for this session and reopens settings to verify the selected radio button. This tests same-session guest state only. It cannot verify cloud persistence.

An extended success yields 19 PNGs. Before the extra checks, the runner writes the ten original screenshot names and `corePassed: true` to summary.json. The final summary adds all successful screenshots and reports `extended` as `passed`, `failed` or `not-started`. A stopped run can leave the checkpoint at `running`. Treat only `passed: true` as a full success. Any failed stage exits nonzero. Collect the directory even on failure.

## Optional navigation and voice fallback

    python3 validation/android/smoke.py --serial emulator-5554 --output artifacts/android-navigation --extended --navigation

The full run yields 25 PNGs. It checks Journey, Bible, You and Today, then opens and exits the focused Music library. At **Use voice**, guests must see an access message and **Type instead** while the microphone stays ungranted. The runner checks both the header and Android Back controls from that editor. A system permission dialog or a recording screen blocks this path.

## Offline parser tests

To check parser logic and synthetic navigation without an emulator, run the following command. This checks the driver only.

    python3 -B -m unittest discover -s validation/android -v
