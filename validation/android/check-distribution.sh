#!/usr/bin/env bash
# Verify APK identity before installing it on an empty CI emulator.
set -euo pipefail
: "${ANDROID_HOME:?Install the Android SDK}"
manifest=validation/android/candidate.json
file="$RUNNER_TEMP/build.apk"
code=$(node -p "require('./$manifest').versionCode")
url=$(node -p "require('./$manifest').url")
[[ "$url" == "https://mypromises.xyz/downloads/Promises-1.0.0-21.apk" || "$url" =~ ^https://expo.dev/artifacts/eas/[a-zA-Z0-9_-]+\.apk$ ]]
curl -fsSL --proto '=https' --retry 2 --max-time 120 -D "$RUNNER_TEMP/release-headers" -o "$file" "$url"
if [[ "$url" == https://mypromises.xyz/* ]]; then
  grep -i '^content-type: application/vnd.android.package-archive' "$RUNNER_TEMP/release-headers"
  grep -i '^content-disposition: attachment' "$RUNNER_TEMP/release-headers"
  [[ "$(stat -c%s "$file")" == "$(node -p "require('./$manifest').size")" ]]
  echo "$(node -p "require('./$manifest').sha256")  $file" | sha256sum -c -
  curl -fsSL --proto '=https' --max-time 20 "$url.sha256" | grep -F "$(node -p "require('./$manifest').sha256")  Promises-1.0.0-21.apk"
  echo 'website=true' >> "$GITHUB_OUTPUT"
fi
sdk=$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | grep -E '/[0-9]+\.[0-9]+\.[0-9]+$' | sort -V | tail -1)
expected=$(node -p "require('./$manifest').certificate.replaceAll(':','').toLowerCase()")
echo "APKCHECK $code $(stat -c%s "$file") $(sha256sum "$file" | cut -d ' ' -f1) $expected" 
"$sdk/apksigner" verify --print-certs "$file" > "$RUNNER_TEMP/certificate.txt"
grep -F "certificate SHA-256 digest: $expected" "$RUNNER_TEMP/certificate.txt"
"$sdk/aapt" dump badging "$file" > "$RUNNER_TEMP/package.txt"
grep -F "package: name='com.onenetservers.ignitepromises' versionCode='$code'" "$RUNNER_TEMP/package.txt"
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
