# Promises guest smoke test

Run on a dedicated, unlocked, newly created API 35 x86_64 emulator with an English UI, stock keyboard, no accounts, no saved app data and no other apps or notifications. Use a tall portrait display (1080 × 2400 at 420 dpi or equivalent) to see four feeling cards together. Disable emulator animations before starting so all three welcome scenes wait for manual input. Allow up to six minutes for a cold startup and UI automation. Use Python 3.9+ and Android platform tools on PATH.

Install the non-debuggable production APK separately. The APK needs x86_64 support. The script verifies package, emulator properties, release flags and uninterrupted process lifetime. It cannot certify signing, build environment or provider configuration. It neither resets the app nor installs software. Start each run with a fresh emulator and a new output directory.

Run from the repository root.

    python3 validation/android/smoke.py --serial emulator-5554 --output artifacts/android-smoke

The guest checks in with “I am very worried”, selects Worried, opens Psalm 46:1 and a guided prayer, then uses Android Back twice to verify the four choices and original text. A local reading fallback can satisfy the test. The runner never signs in, saves, opens music, submits a report, accesses account settings or starts voice. The app itself may perform normal public lookups.

A successful run yields ten numbered PNGs and summary.json. Failures exit nonzero and retain only already verified checkpoints and a sanitized summary. Screen trees are transient, and crash details stay out of the artifacts. Use a disposable emulator because screenshots include system UI. Inspect the images for clipping and contrast separately.

To check parser logic and synthetic navigation without an emulator, run the following command. This checks the driver only.

    python3 -B -m unittest discover -s validation/android -v
