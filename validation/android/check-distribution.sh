#!/usr/bin/env bash
# Verify the exact signed APK published in the website build.
set -euo pipefail
: "${ANDROID_HOME:?Install the Android SDK}"
code="${1:-$(node -p "require('./releases/android/current.json').versionCode")}"
[[ "$code" == 21 || "$code" == 22 || "$code" == 23 || "$code" == 25 ]]
manifest="releases/android/$code.json"
file="public/downloads/Promises-1.0.0-$code.apk"
sdk=$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | grep -E '/[0-9]+\.[0-9]+\.[0-9]+$' | sort -V | tail -1)
expected=$(node -p "require('./$manifest').certificate.replaceAll(':','').toLowerCase()")
echo "$(node -p "require('./$manifest').sha256")  $file" | sha256sum -c -
"$sdk/apksigner" verify --print-certs "$file" > "$RUNNER_TEMP/certificate.txt"
grep -F "certificate SHA-256 digest: $expected" "$RUNNER_TEMP/certificate.txt"
test "$(grep -c "^Signer #[0-9]* certificate SHA-256 digest:" "$RUNNER_TEMP/certificate.txt")" = 1
"$sdk/aapt" dump badging "$file" > "$RUNNER_TEMP/package.txt"
grep -F "package: name='com.onenetservers.ignitepromises' versionCode='$code'" "$RUNNER_TEMP/package.txt"
if grep -q application-debuggable "$RUNNER_TEMP/package.txt"; then exit 1; fi
grep -F 'native-code:' "$RUNNER_TEMP/package.txt"
python3 - "$file" "$code" <<'PY'
import sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as apk:
 bundle=apk.read('assets/index.android.bundle')
 labels=['DAILY DEVOTIONAL','Explore faith','Music','Open Today','From Today','Saved verses','Reminders','Prayer partners','https://api.mypromises.xyz'] if sys.argv[2] in ('21','22') else ['Open Today','Explore faith','Reminders','Saved verses','My default Bible','Prayer Board','https://api.mypromises.xyz']
 if sys.argv[2]=='25': labels+=['mood-worried','mood-hopeful','gathering-sunset','room-worship','Finish prayer']
 for label in labels:
  if label.encode() not in bundle: raise SystemExit('Missing text in release: '+label)
 if b'Battle Today' in bundle: raise SystemExit('Stale heading in release')
print('Verified Today, dashboard shortcuts and production API in packaged bundle')
PY
