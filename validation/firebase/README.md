# Promises on Firebase Test Lab

Use a tall portrait Android phone in [Firebase Test Lab](https://firebase.google.com/docs/test-lab) to check the guest interface and detect launch failures. Keep the existing GitHub browser checks and the deterministic [Android emulator journey](../android/README.md). Test signed-in recovery, headset routing, Bluetooth interruptions and two-person worship separately. Run load tests on dedicated infrastructure.

The [Robo script](https://firebase.google.com/docs/test-lab/android/robo-scripts-reference) checks all three introduction screens, opens **Sign in**, chooses **Continue as guest**, visits the empty Journey, then returns to Today and opens **Check in**. It checks the voice access message, opens **Type instead**, goes back, then chooses **Choose feelings** and **Worried**. It reviews that selection and checks the reading and card action. Strict execution stops on a missing selector and requests termination after the final assertion. The script enters no personal data and does not submit credentials or start recording. Test Lab may grant permissions before launch. Verify the ungranted microphone on the emulator separately.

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

The runner checks the repository testing profile, approved digest, release flags, package, testing App Link, account callback scheme, API origin and embedded Clerk key type. It checks for network, microphone, biometric and playback permissions and rejects broad storage, overlay or background microphone access. The app includes both environment constants, so finding a test URL alone cannot prove isolation. A dry run cannot prove build provenance, actual server configuration, signing or plan eligibility. Stop on a mismatch and check the Expo receipt. Do not bypass the checks for an older build.

## Submit and record

After confirming the dry run, project and remaining free quota, append `--submit` to the same command. One [Android Robo test](https://docs.cloud.google.com/sdk/gcloud/reference/firebase/test/android/run) runs for up to two minutes in portrait, with no automatic Google login, no video and no requested flaky retries. A local marker under `~/.cache/promises-test-lab` reserves the project slot for that UTC date even if the command fails. Use one designated workstation. The marker cannot coordinate multiple machines or cloud jobs.

Record the EAS build ID, commit, SHA-256, Firebase matrix link, physical model, API level, date, result and observed crashes or layout problems in the private test report. Preserve the command exit status. Count a run as successful only after reviewing Test Lab results. Keep raw logs, result links and screenshots out of public Git.
