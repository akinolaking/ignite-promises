#!/usr/bin/env bash
# Verify the exact signed APK published in the website build.
set -euo pipefail
: "${ANDROID_HOME:?Install the Android SDK}"
manifest=releases/android/21.json
file="public/downloads/Promises-1.0.0-21.apk"
sdk=$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | grep -E '/[0-9]+\.[0-9]+\.[0-9]+$' | sort -V | tail -1)
expected=$(node -p "require('./$manifest').certificate.replaceAll(':','').toLowerCase()")
echo "$(node -p "require('./$manifest').sha256")  $file" | sha256sum -c -
"$sdk/apksigner" verify --print-certs "$file" > "$RUNNER_TEMP/certificate.txt"
grep -F "certificate SHA-256 digest: $expected" "$RUNNER_TEMP/certificate.txt"
"$sdk/aapt" dump badging "$file" > "$RUNNER_TEMP/package.txt"
grep -F "package: name='com.onenetservers.ignitepromises' versionCode='21'" "$RUNNER_TEMP/package.txt"
if grep -q application-debuggable "$RUNNER_TEMP/package.txt"; then exit 1; fi
grep -F 'native-code:' "$RUNNER_TEMP/package.txt"
python3 - "$file" <<'PY'
import sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as apk:
 bundle=apk.read('assets/index.android.bundle')
 for label in ['DAILY DEVOTIONAL','Explore faith','Music','Open Today','From Today','Saved verses','Reminders','Prayer partners','https://api.mypromises.xyz']:
  if label.encode() not in bundle: raise SystemExit('Missing text in release: '+label)
 if b'Battle Today' in bundle: raise SystemExit('Stale heading in release')
print('Verified Today, dashboard shortcuts and production API in packaged bundle')
PY
