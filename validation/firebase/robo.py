"""Signed-out entry check for an isolated Expo testing APK. Dry run by default."""
import argparse
import base64
import datetime
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET
import zipfile

ROOT = Path(__file__).resolve().parents[2]
HOST = "ignite-promises-testing.vercel.app"
PACKAGE = "com.onenetservers.ignitepromises"
SCRIPT_NAME = "signed-out-entry"
ENTRY_LABELS = ("Welcome back", "Create an account", "You must be 16 or older to join.",
                "Continue with Google", "Continue with email")
RETIRED_ACTIONS = ("Continue as guest", "Continue offline as guest", "Use offline guest mode")
A = "{http://schemas.android.com/apk/res/android}"
REQUIRED = {"INTERNET", "RECORD_AUDIO", "USE_BIOMETRIC", "FOREGROUND_SERVICE_MEDIA_PLAYBACK"}
BLOCKED = {"READ_EXTERNAL_STORAGE", "WRITE_EXTERNAL_STORAGE", "READ_MEDIA_IMAGES",
           "MANAGE_EXTERNAL_STORAGE", "SYSTEM_ALERT_WINDOW", "FOREGROUND_SERVICE_MICROPHONE"}


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def verify_profile():
    builds = json.loads((ROOT / "mobile/eas.json").read_text())["build"]
    profile = builds["testing"]
    merged = {**builds["preview"], **profile}
    require(profile.get("extends") == "preview" and merged.get("environment") == "preview"
            and merged.get("distribution") == "internal" and merged["android"]["buildType"] == "apk"
            and merged["env"].get("EXPO_PUBLIC_BUILD_CHANNEL") == "testing"
            and merged["env"].get("EXPO_PUBLIC_API_URL") == "https://" + HOST,
            "Review the testing profile before running Test Lab.")


def verify_manifest(xml):
    manifest = ET.fromstring(xml)
    require(manifest.get("package") == PACKAGE, "Unexpected Android package.")
    app = manifest.find("application")
    require(app is not None and app.get(A + "debuggable", "false") == "false",
            "Use a non-debuggable testing APK.")
    permissions = {item.get(A + "name") for item in manifest
                   if item.tag in ("uses-permission", "uses-permission-sdk-23", "uses-permission-sdk-m")}
    require(all("android.permission." + key in permissions for key in REQUIRED),
            "Missing network, voice, unlock or playback permission.")
    require(not any("android.permission." + key in permissions for key in BLOCKED),
            "Unexpected storage, overlay or background microphone permission.")
    links = []
    schemes = set()
    for intent in manifest.iter("intent-filter"):
        for datum in intent.findall("data"):
            schemes.add(datum.get(A + "scheme"))
            if datum.get(A + "scheme") in ("http", "https"):
                links.append((datum.get(A + "scheme"), datum.get(A + "host"),
                              datum.get(A + "pathPrefix"), intent.get(A + "autoVerify")))
    require(links == [("https", HOST, "/j/", "true")], "Missing or conflicting testing App Link.")
    require("ignitepromises" in schemes, "Missing native account callback scheme.")


def verify_bundle(apk):
    # Both URL constants and bare pk_* prefixes occur in both builds. Require a
    # complete encoded test key and reject a full production key in the bundle.
    with zipfile.ZipFile(apk) as archive:
        matches = [i for i in archive.infolist() if i.filename == "assets/index.android.bundle"]
        require(len(matches) == 1 and matches[0].file_size <= 64 * 1024**2,
                "Missing or unsupported Expo Android bundle.")
        bundle = archive.read(matches[0])
    require(("https://" + HOST).encode() in bundle, "Testing API origin missing.")
    found = set()
    for kind, encoded in re.findall(rb"(?=pk_(test|live)_([A-Za-z0-9+/]{8,344}={0,2}))", bundle):
        # Hermes may concatenate adjacent strings. Stop at Clerk's domain terminator.
        raw = base64.b64decode(encoded[:len(encoded) // 4 * 4])
        domain, terminator, _ = raw.partition(b"$")
        if terminator and re.fullmatch(rb"[A-Za-z0-9.-]+\.[A-Za-z]+", domain):
            found.add(kind)
    require(found == {b"test"}, "Expected a Clerk test deployment only.")

    # Refuse an older QA build before upload. The emulator and member suite
    # separately check the visible controls and app routing at runtime.
    def includes(label):
        return label.encode("ascii") in bundle or label.encode("utf-16le") in bundle

    require(not any(includes(label) for label in RETIRED_ACTIONS),
            "An obsolete entry action is present in the APK.")
    require(all(includes(label) for label in ENTRY_LABELS),
            "Expected the current account-only entry screens.")


def entry_script():
    # Firebase's single-script syntax has a configuration line followed by the
    # action array. Strict mode prevents a missing selector from being skipped.
    options = {"executionMode": {"strict": True, "dismiss_popups": False, "notify": False},
               "postscript": {"terminate": True}}
    steps = []

    def pause(ms):
        steps.append({"eventType": "WAIT", "delayTime": ms})

    def expect(**widget):
        condition = ({"condition": "element_present", "elementDescriptors": [widget]}
                     if widget else {"condition": "app_under_test_shown"})
        steps.append({"eventType": "ASSERTION", "contextDescriptor": condition})

    def click(label):
        require(label in ("Next", "Sign in", "Create an account", "Back"),
                "Only signed-out navigation is allowed.")
        expect()
        steps.append({"eventType": "VIEW_CLICKED", "elementDescriptors": [{"contentDescription": label}]})

    def account_fields():
        expect(text="Email address")
        expect(contentDescription="Continue with Google")
        expect(contentDescription="Continue with email")
        expect(contentDescription="Back")

    def login():
        expect()
        expect(text="Welcome back")
        expect(text="Sign in to continue your journey.")
        account_fields()
        expect(contentDescription="Create an account")

    # Wait for the explicit introduction progress label at each step.
    pause(5000)
    for step in range(1, 4):
        expect(contentDescription=f"Introduction {step} of 3")
        click("Next" if step < 3 else "Sign in")
    login()
    click("Create an account")
    expect()
    expect(text="Create an account")
    expect(text="Your age")
    expect(text="You must be 16 or older to join.")
    account_fields()
    expect(text="Already have an account?")
    expect(contentDescription="Sign in")
    click("Back")
    login()
    click("Back")
    expect(contentDescription="Introduction 3 of 3")
    click("Sign in")
    login()
    expect()
    return '"roboscript": ' + json.dumps(options) + "\n" + json.dumps(steps, indent=2) + "\n"


def command(project, model, version, path):
    require(re.fullmatch(r"promises-(?:test|qa)(?:-[a-z0-9-]*[a-z0-9])?", project)
            and len(project) <= 30, "Use a dedicated Promises QA project.")
    require(re.fullmatch(r"[a-zA-Z0-9._-]{1,64}", model) and re.fullmatch(r"[0-9]{2}", version),
            "Select exactly one device model and API level.")
    return ["gcloud", "firebase", "test", "android", "run", "--project=" + project,
            "--type=robo", "--app=" + str(path), "--robo-script=" + str(Path(path).with_name(SCRIPT_NAME + ".json")),
            f"--device=model={model},version={version},locale=en,orientation=portrait",
            "--timeout=2m", "--num-flaky-test-attempts=0", "--no-auto-google-login",
            "--no-record-video"]


def reserve(folder, project, digest):
    day = datetime.datetime.now(datetime.timezone.utc).date().isoformat()
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    try:
        with (folder / f"{project}-{day}").open("x") as stamp:
            stamp.write(digest + "\n")
    except FileExistsError:
        raise ValueError("Local daily Test Lab slot already used for this project.") from None


def run(args):
    verify_profile()
    require(args.apk.is_file() and args.apk.suffix.lower() == ".apk", "Provide a local APK.")
    require(re.fullmatch("[0-9a-f]{64}", args.sha256), "Invalid SHA-256.")
    # Only the private, verified copy reaches gcloud, even if the source changes.
    with tempfile.TemporaryDirectory() as folder:
        frozen = Path(folder) / "testing.apk"
        cmd = command(args.project, args.model, args.api, frozen)
        shutil.copyfile(args.apk, frozen)
        sha = hashlib.sha256()
        with frozen.open("rb") as stream:
            for chunk in iter(lambda: stream.read(1024**2), b""):
                sha.update(chunk)
        require(sha.hexdigest() == args.sha256, "APK did not match the approved testing digest.")
        manifest = subprocess.run(["apkanalyzer", "manifest", "print", str(frozen)],
                                  capture_output=True, check=True).stdout
        verify_manifest(manifest)
        verify_bundle(frozen)
        frozen.with_name(SCRIPT_NAME + ".json").write_text(entry_script(), encoding="utf-8")
        print(json.dumps({"project": args.project, "model": args.model, "api": args.api,
                          "sha256": args.sha256, "mode": "submit" if args.submit else "dry-run",
                          "seconds": 120, "devices": 1, "autoGoogleLogin": False,
                          "script": SCRIPT_NAME, "strict": True}), flush=True)
        if args.submit:
            require(shutil.which("gcloud"), "Install the Google Cloud CLI.")
            reserve(Path.home() / ".cache" / "promises-test-lab", args.project, args.sha256)
            return subprocess.run(cmd).returncode
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--apk", type=Path, required=True)
    for name in ("project", "model", "api", "sha256"):
        parser.add_argument("--" + name, required=True)
    parser.add_argument("--submit", action="store_true", help="Upload the verified testing APK and run Robo")
    try:
        return run(parser.parse_args())
    except (OSError, ValueError, ET.ParseError, KeyError, zipfile.BadZipFile, subprocess.CalledProcessError) as cause:
        parser.error(str(cause) if isinstance(cause, ValueError) else
                     "Unable to verify the testing APK or launch a required local tool.")


if __name__ == "__main__":
    raise SystemExit(main())
