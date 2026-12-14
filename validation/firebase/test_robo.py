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
      <application><activity><intent-filter android:autoVerify="true">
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

    def archive(self, keys):
        with zipfile.ZipFile(self.args.apk, "w") as z:
            z.writestr("assets/index.android.bundle", b"https://" + robo.HOST.encode() +
                       b" pk_live_ pk_test_ " + keys)
        self.args.sha256 = hashlib.sha256(self.args.apk.read_bytes()).hexdigest()

    def test_disabled_by_default(self):
        output = io.StringIO()
        with patch("robo.subprocess.run") as sdk, contextlib.redirect_stdout(output):
            sdk.return_value.stdout = manifest().encode()
            self.assertEqual(robo.run(self.args), 0)
            self.assertEqual(json.loads(output.getvalue())["mode"], "dry-run")
            self.assertEqual(sdk.call_count, 1)
            self.assertEqual(sdk.call_args.args[0][0], "apkanalyzer")

    def test_manifest_marker(self):
        for bad in (manifest("live.mypromises.xyz"), manifest(other='<data android:scheme="https"/>'),
                    manifest().replace(robo.PACKAGE, "wrong"), manifest().replace("/j/", "/")):
            with self.assertRaises(ValueError):
                robo.verify_manifest(bad)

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
        with patch("robo.subprocess.run") as sdk, patch("robo.shutil.which", return_value="mock"), \
                patch("robo.Path.home", return_value=self.root), contextlib.redirect_stdout(io.StringIO()):
            sdk.return_value.stdout = manifest().encode()
            sdk.return_value.returncode = 9
            self.assertEqual(robo.run(self.args), 9)
            cmd = sdk.call_args.args[0]
            self.assertEqual(cmd[:5], ["gcloud", "firebase", "test", "android", "run"])
            self.assertEqual(sum(x.startswith("--device=") for x in cmd), 1)
            for flag in ("--no-auto-google-login", "--type=robo", "--num-flaky-test-attempts=0",
                         "--timeout=2m", "--no-record-video"):
                self.assertIn(flag, cmd)
            with self.assertRaises(ValueError):
                robo.run(self.args)
            self.assertEqual(sum(c.args[0][0] == "gcloud" for c in sdk.call_args_list), 1)
