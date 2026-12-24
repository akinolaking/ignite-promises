"""Offline tests with dummy archives and mock SDK calls only."""
import contextlib
import hashlib
import io
import json
from pathlib import Path
from types import SimpleNamespace
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import robo


def manifest(host=robo.HOST, other=""):
    return f"""<manifest package="{robo.PACKAGE}" xmlns:android="http://schemas.android.com/apk/res/android">
      <uses-permission android:name="android.permission.INTERNET"/>
      <uses-permission android:name="android.permission.RECORD_AUDIO"/>
      <uses-permission android:name="android.permission.USE_BIOMETRIC"/>
      <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK"/>
      <application><activity><intent-filter><data android:scheme="ignitepromises"/></intent-filter>
      <intent-filter android:autoVerify="true">
      <data android:scheme="https" android:host="{host}" android:pathPrefix="/j/"/>
      {other}</intent-filter></activity></application></manifest>"""


def dummy(kind):
    return b"pk_" + kind + b"_" + robo.base64.b64encode(b"sample.example.invalid$")


class TestRobo(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.args = SimpleNamespace(apk=self.root / "mock.apk", submit=False,
                                    project="promises-test-example", model="example", api="35")
        self.archive(dummy(b"test"))

    def archive(self, keys, labels=None):
        if labels is None:
            labels = b"Welcome back|Create an account|You must be 16 or older to join.|Continue with Google|Continue with email"
        with zipfile.ZipFile(self.args.apk, "w") as z:
            z.writestr("assets/index.android.bundle", b"https://" + robo.HOST.encode() +
                       b" pk_live_ pk_test_ " + keys + b" " + labels)
        self.args.sha256 = hashlib.sha256(self.args.apk.read_bytes()).hexdigest()

    def test_disabled_by_default(self):
        output = io.StringIO()
        with patch("robo.subprocess.run") as sdk, contextlib.redirect_stdout(output):
            sdk.return_value.stdout = manifest().encode()
            self.assertEqual(robo.run(self.args), 0)
            report = json.loads(output.getvalue())
            self.assertEqual(report["mode"], "dry-run")
            self.assertEqual(report["script"], "signed-out-entry")
            self.assertTrue(report["strict"])
            self.assertEqual(sdk.call_count, 1)
            self.assertEqual(sdk.call_args.args[0][0], "apkanalyzer")

    def test_manifest_marker(self):
        for bad in (manifest("live.mypromises.xyz"), manifest(other='<data android:scheme="https"/>'),
                    manifest().replace(robo.PACKAGE, "wrong"), manifest().replace("/j/", "/"),
                    manifest().replace('"ignitepromises"', '"wrong"'),
                    manifest().replace("<application>", '<application android:debuggable="true">')):
            with self.assertRaises(ValueError):
                robo.verify_manifest(bad)

    def test_permission_scope(self):
        for permission in ("INTERNET", "USE_BIOMETRIC", "RECORD_AUDIO", "FOREGROUND_SERVICE_MEDIA_PLAYBACK"):
            with self.subTest(missing=permission), self.assertRaisesRegex(ValueError, "Missing network"):
                robo.verify_manifest(manifest().replace("permission."+permission, "permission.OTHER"))
        expo = json.loads((robo.ROOT / "mobile/app.json").read_text())["expo"]
        blocked = set(expo["android"]["blockedPermissions"])
        blocked.update({"android.permission.FOREGROUND_SERVICE_MICROPHONE", "android.permission.MANAGE_EXTERNAL_STORAGE"})
        for tag in ("uses-permission", "uses-permission-sdk-23"):
            for permission in blocked:
                xml = manifest().replace("<application>", f'<{tag} android:name="{permission}"/><application>')
                with self.subTest(blocked=permission,tag=tag), self.assertRaisesRegex(ValueError, "Unexpected storage"):
                    robo.verify_manifest(xml)

    def test_entry_route_is_strict_and_stops_before_free_crawling(self):
        header, sequence = robo.entry_script().split("\n", 1)
        config = json.loads("{" + header + "}")["roboscript"]
        self.assertTrue(config["executionMode"]["strict"])
        self.assertFalse(config["executionMode"]["dismiss_popups"])
        self.assertTrue(config["postscript"]["terminate"])
        steps = json.loads(sequence)
        targets, checkpoints = [], []
        for index, step in enumerate(steps):
            event = step["eventType"]
            self.assertIn(event, ("WAIT", "ASSERTION", "VIEW_CLICKED"))
            if event == "VIEW_CLICKED":
                self.assertEqual(steps[index-1]["contextDescriptor"], {"condition":"app_under_test_shown"})
                targets.append(step["elementDescriptors"][0]["contentDescription"])
            if event == "ASSERTION":
                checkpoints.extend(step["contextDescriptor"].get("elementDescriptors", []))
        self.assertEqual(targets, ["Next", "Next", "Sign in", "Create an account", "Back", "Back", "Sign in"])
        self.assertEqual(steps[-1], {"eventType": "ASSERTION",
                                     "contextDescriptor": {"condition": "app_under_test_shown"}})
        self.assertFalse(config["executionMode"]["notify"])
        for step in range(1, 4):
            self.assertEqual(checkpoints.count({"contentDescription": f"Introduction {step} of 3"}),
                             2 if step == 3 else 1)
        for label in ("Welcome back", "Sign in to continue your journey."):
            self.assertEqual(checkpoints.count({"text": label}), 3)
        for label in ("Create an account", "Your age", "You must be 16 or older to join.", "Already have an account?"):
            self.assertEqual(checkpoints.count({"text": label}), 1)
        self.assertEqual(checkpoints.count({"text": "Email address"}), 4)
        for label in ("Continue with Google", "Continue with email", "Back"):
            self.assertEqual(checkpoints.count({"contentDescription": label}), 4)
        self.assertNotRegex(sequence, r"(?i)guest|check in|journey entry|password|send code|facebook")

    def test_only_intro_sign_in_actions_and_safe_back_from_empty_forms(self):
        steps = json.loads(robo.entry_script().split("\n", 1)[1])
        preceding = []
        screens = []
        for step in steps:
            if step["eventType"] == "ASSERTION":
                preceding.extend(step["contextDescriptor"].get("elementDescriptors", []))
            if step["eventType"] == "VIEW_CLICKED":
                targets = step["elementDescriptors"]
                self.assertEqual(len(targets), 1)
                target = targets[0]
                self.assertEqual(set(target), {"contentDescription"})
                label = target["contentDescription"]
                if label == "Sign in":
                    self.assertEqual(preceding, [{"contentDescription": "Introduction 3 of 3"}])
                if label == "Create an account":
                    self.assertIn({"text": "Welcome back"}, preceding)
                if label == "Back":
                    self.assertIn({"contentDescription": "Back"}, preceding)
                    screens.append(preceding[0])
                preceding = []
        self.assertEqual(screens, [{"text": "Create an account"}, {"text": "Welcome back"}])
        self.assertIn({"text": "Welcome back"}, preceding)

    def test_earlier_entry_or_missing_account_controls_block_before_upload(self):
        self.args.submit = True
        with patch("robo.subprocess.run") as sdk, patch("robo.reserve") as reserve:
            sdk.return_value.stdout = manifest().encode()
            for retired in ("Continue as guest", "Continue offline as guest", "Use offline guest mode"):
                for encoding in ("ascii", "utf-16le"):
                    self.archive(dummy(b"test") + b" " + retired.encode(encoding))
                    with self.assertRaisesRegex(ValueError, "obsolete entry"):
                        robo.run(self.args)
            self.archive(dummy(b"test"), labels=b"Welcome back|Create an account")
            with self.assertRaisesRegex(ValueError, "account-only"):
                robo.run(self.args)
            reserve.assert_not_called()
            self.assertTrue(all(call.args[0][0] == "apkanalyzer" for call in sdk.call_args_list))

    def test_entry_script_matches_current_mobile_labels(self):
        # Keep the scripted route tied to the app, even on CI with no APK.
        source = (robo.ROOT / "mobile/Arrival.js").read_text(encoding="utf-8")
        steps = json.loads(robo.entry_script().split("\n", 1)[1])
        self.assertIn("Introduction ${step+1} of 3", source)
        for step in steps:
            context = step.get("contextDescriptor", step)
            for descriptor in context.get("elementDescriptors", []):
                for label in descriptor.values():
                    if not label.startswith("Introduction "):
                        self.assertIn(label, source)
        for label in robo.ENTRY_LABELS:
            self.assertIn(label, source)
        for label in robo.RETIRED_ACTIONS:
            self.assertNotIn(label, source)

    def test_bundle_requires_only_test_key(self):
        for key in (b"", dummy(b"live"), dummy(b"test")+dummy(b"live")):
            self.archive(key)
            with self.assertRaises(ValueError):
                robo.verify_bundle(self.args.apk)

    def test_digest_precedes_tool_calls(self):
        self.args.sha256 = "0" * 64
        with patch("robo.subprocess.run") as sdk, self.assertRaises(ValueError):
            robo.run(self.args)
        sdk.assert_not_called()

    def test_reject_wrong_project_and_matrix(self):
        for p, m, v in [("promises-production", "phone", "35"), ("promises-qa", "phone,model=b", "35"),
                        ("promises-qa", "phone", "35,36")]:
            with self.assertRaises(ValueError):
                robo.command(p, m, v, "fake.apk")

    def test_submission_limits_and_propagates_failure(self):
        self.args.submit = True
        def simulate(command, **kwargs):
            if command[0] == "apkanalyzer":
                return SimpleNamespace(stdout=manifest().encode())
            apk = Path(next(x.split("=",1)[1] for x in command if x.startswith("--app=")))
            script, = [Path(x.split("=",1)[1]) for x in command if x.startswith("--robo-script=")]
            self.assertNotEqual(apk, self.args.apk)
            self.assertEqual(script.parent, apk.parent)
            self.assertEqual(script.name, "signed-out-entry.json")
            self.assertEqual(script.read_text(), robo.entry_script())
            self.assertEqual(hashlib.sha256(apk.read_bytes()).hexdigest(), self.args.sha256)
            return SimpleNamespace(returncode=9)
        with patch("robo.subprocess.run") as sdk, patch("robo.shutil.which", return_value="mock"), \
                patch("robo.Path.home", return_value=self.root), contextlib.redirect_stdout(io.StringIO()):
            sdk.side_effect = simulate
            self.assertEqual(robo.run(self.args), 9)
            cmd = sdk.call_args.args[0]
            self.assertEqual(cmd[:5], ["gcloud", "firebase", "test", "android", "run"])
            self.assertEqual(sum(x.startswith("--device=") for x in cmd), 1)
            self.assertFalse(Path(next(x.split("=",1)[1] for x in cmd if x.startswith("--robo-script="))).exists())
            for flag in ("--no-auto-google-login", "--type=robo", "--num-flaky-test-attempts=0",
                         "--timeout=2m", "--no-record-video"):
                self.assertIn(flag, cmd)
            with self.assertRaises(ValueError):
                robo.run(self.args)
            self.assertEqual(sum(c.args[0][0] == "gcloud" for c in sdk.call_args_list), 1)
