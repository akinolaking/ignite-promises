#!/usr/bin/env bash
# Run only on a blank hosted Actions runner. Do not target any connected phone.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
: "${ANDROID_HOME:?Install the Android SDK}"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
image='system-images;android-35;google_apis;x86_64'
sdkmanager --install 'platform-tools' 'emulator' "$image" > "$RUNNER_TEMP/android-sdk.log"
echo no | avdmanager create avd --name promises21 --package "$image" --device pixel_6
emulator -avd promises21 -port 5554 -no-audio -no-boot-anim -no-window -no-snapshot -gpu swiftshader_indirect -no-metrics >"$RUNNER_TEMP/emulator.log" 2>&1 &
emulator_pid=$!
trap 'kill "$emulator_pid" 2>/dev/null || true' EXIT
adb -s emulator-5554 wait-for-device
for i in {1..100}; do
 if [[ $(adb -s emulator-5554 shell getprop sys.boot_completed | tr -d '\r') == 1 ]];then break;fi
 sleep 2
done
adb -s emulator-5554 shell input keyevent 82
adb -s emulator-5554 shell wm size 1080x2400
adb -s emulator-5554 shell wm density 420
curl -fsSL --proto '=https' --retry 2 --max-time 120 -o "$RUNNER_TEMP/promises19.apk" 'https://expo.dev/artifacts/eas/M5PhzscsS81Klu3OLVKzxK7sXB7VsidCgbLI92Wx9bg.apk'
echo '4de84bdc4f5a9287bea76025313c7ee9750e0330c80c31db16b998436c26c4dc  '"$RUNNER_TEMP/promises19.apk" | sha256sum -c -
adb -s emulator-5554 install "$RUNNER_TEMP/promises19.apk"
adb -s emulator-5554 install -r "$RUNNER_TEMP/build.apk"
adb -s emulator-5554 shell dumpsys package com.onenetservers.ignitepromises > "$RUNNER_TEMP/installed.txt"
code=$(node -p "require('./validation/android/candidate.json').versionCode")
grep -F "versionCode=$code "  "$RUNNER_TEMP/installed.txt"
python3 validation/android/smoke.py --serial emulator-5554 --output artifacts/android-smoke
