# Promises on Firebase Test Lab

Use a tall portrait Android phone in [Firebase Test Lab](https://firebase.google.com/docs/test-lab) to detect launch failures and check the signed-out account screens. Promises requires sign-in for member features. The previous guest check-in sequence no longer applies.

The [Robo script](https://firebase.google.com/docs/test-lab/android/robo-scripts-reference) checks the three introduction progress labels, then opens **Sign in**. It verifies that **Welcome back** offers Google, email and **Create an account**. On the creation form it checks the age field, the 16-year minimum, the email and Google options and the return link. It uses the header **Back** button to return to sign-in, goes back to the last introduction, then opens sign-in again. The script stops there. It enters no data, chooses no provider and accepts no consent.

Keep the [Android emulator checks](../android/README.md) for empty fields, absence of additional entry buttons, Android Back and ungranted microphone permission. Test Lab may grant permissions before launch. The [native component tests](../native/README.md) use synthetic sessions for member check-ins, prayers, settings, offline draft recovery, account isolation and Live. Test real sign-in, headset routing, Bluetooth interruptions and two-person worship separately.

## Prepare a private test

1. Choose an isolated Promises QA Firebase project on Spark with an ID beginning with `promises-qa` or `promises-test`. Confirm ownership, plan and remaining [quota](https://firebase.google.com/docs/test-lab/usage-quotas-pricing) in Firebase before submission. This script cannot detect a plan change or prevent charges on Blaze. No Firebase SDK, production project or database migration is needed.
2. From the official OneNet Servers Expo project, choose [the testing profile](../../mobile/README.md) and Preview environment with a Clerk test publishable key. Check the build profile, source revision and download origin in Expo. Record the approved APK SHA-256 during intake. Keep the APK and receipt outside Git. **Do not submit the production release APK, including build 6.**
3. Confirm the test backend contains only synthetic records, with sales, real notifications and live integrations disabled. Robo can interact with screens unpredictably. No real user accounts or private check-ins. Even with video off, screenshots and logs may contain visible data. Restrict result access and retention.
4. Use Python 3.9+ and the Android SDK command-line tools with `apkanalyzer` on PATH. For submission, use an approved Google Cloud CLI login with access to this test project. Choose one available physical model and API level with `gcloud firebase test android models list --project="$QA_PROJECT"`. Do not copy credentials into the repository.

## Validate locally

Run the tests from the repository root. All SDK calls in these unit tests are simulated.

    python3 -B -m unittest discover -s validation/firebase -v

Set the variables below to the intake receipt, local APK path and chosen device values. The default run launches the local manifest reader only.

    python3 -B validation/firebase/robo.py \
      --project "$QA_PROJECT" --model "$MODEL" --api "$API_LEVEL" \
      --apk "$TEST_APK" --sha256 "$APPROVED_SHA256"

The dry-run summary should identify `signed-out-entry`, strict mode and one device. The runner checks the repository testing profile, approved digest, release flags, package, testing App Link, account callback scheme, API origin and embedded Clerk key type. It rejects APKs with retired guest buttons or missing sign-in and registration labels. This is a static check of English bundle strings. Use the emulator and component tests to verify actual access control.

The runner also checks for network, microphone, biometric and playback permissions and rejects broad storage, overlay or background microphone access. The app includes both environment constants, so finding a test URL alone cannot prove isolation. A dry run cannot prove build provenance, actual server configuration, signing or plan eligibility. Stop on a mismatch and check the Expo receipt. Do not bypass the checks for an older build.

## Submit and record

After confirming the dry run, project and remaining free quota, append `--submit` to the same command. One [Android Robo test](https://docs.cloud.google.com/sdk/gcloud/reference/firebase/test/android/run) runs for up to two minutes in portrait, with no automatic Google login, no video and no requested flaky retries. Strict mode requires every selector to match. The script requests termination after its final assertion. A local marker under `~/.cache/promises-test-lab` reserves the project slot for that UTC date even if the command fails. Use one designated workstation. The marker cannot coordinate multiple machines or cloud jobs.

Record the EAS build ID, commit, SHA-256, Firebase matrix link, physical model, API level, date, result and observed crashes or layout problems in the private test report. Preserve the command exit status. Review Test Lab results for all expected screens and the final return to sign-in. A pass verifies only the public entry flow. Keep raw logs, result links and screenshots out of public Git.
