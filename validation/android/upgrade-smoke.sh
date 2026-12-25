#!/usr/bin/env bash
# Run only on a blank hosted Actions runner. Do not target any connected phone.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
: "${ANDROID_HOME:?Install the Android SDK}"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
export ANDROID_USER_HOME="$HOME/.android"
export ANDROID_EMULATOR_HOME="$ANDROID_USER_HOME"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME"
image='system-images;android-35;google_apis;x86_64'
sdkmanager --install 'platform-tools' 'emulator' "$image" > "$RUNNER_TEMP/android-sdk.log"
echo no | avdmanager create avd --name promises21 --package "$image" --device pixel_6
if [[ ! -f "$ANDROID_AVD_HOME/promises21.ini" ]]; then
  ini=$(find "$HOME" -name promises21.ini -print -quit)
  test -n "$ini"
  cp "$ini" "$ANDROID_AVD_HOME/promises21.ini"
fi
"$ANDROID_HOME/emulator/emulator" -list-avds | grep -x promises21
adb start-server
"$ANDROID_HOME/emulator/emulator" -accel-check
"$ANDROID_HOME/emulator/emulator" -avd promises21 -port 5554 -no-audio -no-boot-anim -no-window -no-snapshot -gpu swiftshader -no-metrics -no-snapshot-save -cores 2 -memory 2048 >"$RUNNER_TEMP/emulator.log" 2>&1 &
emulator_pid=$!
trap 'kill "$emulator_pid" 2>/dev/null || true' EXIT
for i in {1..36}; do
 if ! kill -0 "$emulator_pid" || [[ $i == 36 ]]; then
   tail -40 "$RUNNER_TEMP/emulator.log"
   adb devices
   exit 1
 fi
 if timeout 3 adb -s emulator-5554 wait-for-device; then break; fi
done
echo "Android emulator connected"
for i in {1..100}; do
 if [[ $(adb -s emulator-5554 shell getprop sys.boot_completed | tr -d '\r') == 1 ]];then break;fi
 sleep 2
done
if [[ $i == 100 ]];then tail -40 "$RUNNER_TEMP/emulator.log"; exit 1; fi
echo "Android booted"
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
