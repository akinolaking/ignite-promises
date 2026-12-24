"""Offline tests for the signed-out emulator driver. No device or credentials."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch
import xml.etree.ElementTree as ET

from smoke import Smoke, Failure, PACKAGE, SCENES, LOGIN, CREATE, main, nodes, find, verify


PNG = b"\x89PNG\r\n\x1a\nIEND\xaeB\x60\x82"


def screen(*labels, buttons=(), fields=()):
    tree = ET.Element("hierarchy")
    for i, name in enumerate((*labels, *buttons, *fields)):
        field = i >= len(labels) + len(buttons)
        button = not field and i >= len(labels)
        text = {"Email address": "you@example.com", "Your age": "Age in years"}.get(name, "")
        ET.SubElement(tree, "node", {
            "package": PACKAGE, "bounds": f"[10,{100+i*100}][900,{180+i*100}]",
            "text": text if field else name if i % 2 else "",
            "content-desc": name if field or i % 2 == 0 else "",
            "enabled": "true", "focused": "false", "clickable": str(button or field).lower(),
            "class": "android.widget.EditText" if field else "android.widget.Button" if button else "android.view.View"
        })
    return nodes(ET.tostring(tree) + b"\nUI hierarchy dumped")


def intro(step):
    if step == 1:
        return screen("Introduction 1 of 3", "Welcome to, Promises.", buttons=("Next", "Sign in", "Skip"))
    if step == 2:
        return screen("Introduction 2 of 3", "Track your feelings.", "See what changes.",
                      buttons=("Next", "Back", "Skip"))
    return screen("Introduction 3 of 3", "Find comfort in, God’s promises, through Scripture, prayer and music.",
                  buttons=("Sign in", "Back"))


def login():
    return screen("Welcome back", "Sign in to continue your journey.", "Don’t have an account?",
                  buttons=("Back", "Continue with Google", "Continue with email", "Create an account"),
                  fields=("Email address",))


def create():
    return screen("Create an account", "You must be 16 or older to join.", "Already have an account?",
                  buttons=("Back", "Continue with Google", "Continue with email", "Sign in"),
                  fields=("Your age", "Email address"))


def shell(command, **kwargs):
    if "RECORD_AUDIO" in command:
        return "android.permission.RECORD_AUDIO: granted=false, flags=[]"
    if "mInputShown" in command:
        return "mInputShown=false"
    return "mCurrentFocus=Window{ abc u0 " + PACKAGE + "/.MainActivity}"


def driver(path, screens):
    app = Smoke("emulator-5554", path)
    app.start = Mock()
    app.alive = Mock()
    app.screen = Mock(side_effect=screens)
    app.shell = Mock(side_effect=shell)
    app.adb = Mock(return_value=PNG)
    return app


def inputs(app):
    return [c.args[0] for c in app.shell.call_args_list if c.args[0].startswith("input")]


def captures(*screens):
    # Before and after the in-memory capture, the same blank screen must be visible.
    return [view for view in screens for _ in range(2)]


class Checks(unittest.TestCase):
    def test_emulator_and_permission_guards(self):
        app = Smoke("physical-device", Path("."))
        app.shell = Mock()
        with self.assertRaisesRegex(Failure, "emulator serial"):
            app.start()
        app.shell.assert_not_called()
        app.serial = "emulator-5554"
        for values in (["0"], ["1", "34"], ["1", "35", "arm64-v8a"], ["1", "35", "x86_64", "0"],
                       ["1", "35", "x86_64", "1", "flags=[ HAS_CODE DEBUGGABLE ]"],
                       ["1", "35", "x86_64", "1", "flags=[ HAS_CODE ]", "4732"]):
            app.shell = Mock(side_effect=values)
            with self.assertRaises(Failure):
                app.start()
        for state in ("", "android.permission.RECORD_AUDIO: granted=true", "unknown",
                      shell("RECORD_AUDIO") + "\nandroid.permission.RECORD_AUDIO: granted=true"):
            app.shell = Mock(return_value=state)
            with self.assertRaisesRegex(Failure, "microphone"):
                app.check_mic()
            self.assertTrue(app.shell.call_args.args[0].startswith("dumpsys package " + PACKAGE))

    def test_foreground_denies_external_dialog_or_lookalike(self):
        for name in ("com.android.permissioncontroller", PACKAGE + ".other", "other." + PACKAGE):
            app = driver(Path("."), [])
            app.shell = Mock(return_value="mCurrentFocus=Window{ abc u0 " + name + "/.MainActivity}")
            for label in ("Next", "Android Back"):
                with self.assertRaisesRegex(Failure, "foreground"):
                    app.navigate(intro(2), SCENES[1], label)
            self.assertFalse(inputs(app))

    def test_fatal_or_restart(self):
        app = Smoke("emulator-5554", Path("."))
        app.pid = "1"
        app.shell = Mock(return_value="2")
        with self.assertRaisesRegex(Failure, "restarted"):
            app.alive()
        app.shell = Mock(return_value="1")
        app.adb = Mock(return_value=b"FATAL EXCEPTION: main")
        with self.assertRaisesRegex(Failure, "fatal Android crash"):
            app.alive()

    def test_parser_limits_and_labels(self):
        self.assertTrue(find(screen("God’s\npromises"), "God's promises"))
        self.assertFalse(find(screen("Welcome background"), "Welcome back"))
        self.assertIsNone(find(screen("Sign in"), "Sign in", True))
        self.assertIsNone(find(screen(buttons=("Sign in with Google",)), "Sign in", True))
        self.assertIsNone(find(screen(buttons=("Sign in", "Sign in")), "Sign in", True))
        self.assertIsNone(find(screen(fields=("Your age",)), "Your age", True))
        self.assertEqual(nodes(b"<hierarchy><node package='other' bounds='[0,0][1,1]'/></hierarchy>"), [])
        self.assertEqual(nodes(b"<hierarchy><node package='" + PACKAGE.encode() +
                               b"' bounds='[0,0][0,1]'/></hierarchy>"), [])
        self.assertEqual(nodes(b"invalid"), [])

    def test_no_provider_or_form_submission_is_allowed(self):
        app = driver(Path("."), [])
        for marker, view in [(LOGIN, login()), (CREATE, create())]:
            for label in ("Continue with Google", "Continue with email", "Email address", "Your age",
                          "Continue", "Continue secure verification", "Continue as guest"):
                with self.assertRaisesRegex(Failure, "outside signed-out navigation"):
                    app.navigate(view, marker, label)
        with self.assertRaises(Failure):
            app.navigate(intro(1), SCENES[0], "Android Back")
        app.shell.assert_not_called()

    def test_disabled_missing_and_ambiguous_controls_fail(self):
        for view in (login(), create()):
            marker = LOGIN if find(view, LOGIN) else CREATE
            for i, (_, _, attrs) in enumerate(view):
                if attrs["clickable"] != "true":
                    continue
                with self.assertRaises(Failure):
                    verify(view[:i] + view[i + 1:], marker)
                attrs["enabled"] = "false"
                with self.assertRaises(Failure):
                    verify(view, marker)
                attrs["enabled"] = "true"
        with self.assertRaises(Failure):
            verify(login() + screen(buttons=("Create an account",)), LOGIN)
        with self.assertRaises(Failure):
            verify(intro(3) + screen(buttons=("Skip",)), SCENES[2])

    def test_empty_fields_may_show_the_android_hint(self):
        view = create()
        for texts, _, attrs in view[-2:]:
            attrs["hint"] = texts[0]
            texts[:] = ["", ""]
            attrs["text"] = attrs["content-desc"] = ""
        verify(view, CREATE)

    def test_guest_controls_or_signed_in_content_block_all_output(self):
        with tempfile.TemporaryDirectory() as tmp:
            for label in ("Continue offline as guest", "Continue as guest", "Use without an account",
                          "Continue without signing in", "Go straight to dashboard", "Continue with Facebook", "Sign out", "Today", "Journey", "Check in", "Join session"):
                app = driver(Path(tmp), [login() + screen(buttons=(label,))])
                with self.assertRaises(Failure):
                    app.checkpoint("sign-in", LOGIN, "Create an account")
                app.adb.assert_not_called()
                self.assertFalse(inputs(app))
            self.assertFalse(list(Path(tmp).iterdir()))

    def test_autofill_password_focus_and_other_fields_block_capture(self):
        with tempfile.TemporaryDirectory() as tmp:
            for attrs in ({"text": "private@example.org"}, {"password": "true"}, {"focused": "true"}):
                view = login()
                view[-1][2].update(attrs)
                app = driver(Path(tmp), [view])
                with self.assertRaises(Failure) as caught:
                    app.checkpoint("sign-in", LOGIN)
                self.assertNotIn("private", str(caught.exception))
                app.adb.assert_not_called()
            for view in (login() + screen("private@example.org"), login() + screen(fields=("Six-digit email code",)),
                         login() + screen(fields=("Email address",)), login() + screen(fields=("Your age",))):
                with self.assertRaises(Failure):
                    verify(view, LOGIN)
            self.assertFalse(list(Path(tmp).iterdir()))

    def test_keyboard_focus_window_or_view_change_discards_image(self):
        with tempfile.TemporaryDirectory() as tmp:
            for before, after in ((login(), create()), (login(), []), (login(), login() + screen("Sign out"))):
                app = driver(Path(tmp), [before, after])
                with self.assertRaises(Failure):
                    app.checkpoint("sign-in", LOGIN, "Create an account")
                self.assertFalse(inputs(app))
            for state in ("mInputShown=true", "unknown"):
                app = driver(Path(tmp), captures(login()))
                app.shell = Mock(side_effect=[shell("focus"), state])
                with self.assertRaisesRegex(Failure, "keyboard"):
                    app.checkpoint("sign-in", LOGIN)
                app.adb.assert_not_called()
            app = driver(Path(tmp), captures(login()))
            app.shell = Mock(side_effect=[shell("focus"), "mInputShown=false", "other", "other"])
            with self.assertRaisesRegex(Failure, "foreground"):
                app.checkpoint("sign-in", LOGIN)
            app = driver(Path(tmp), captures(login()))
            app.adb.return_value = b"not a screenshot"
            with self.assertRaisesRegex(Failure, "invalid screenshot"):
                app.checkpoint("sign-in", LOGIN)
            self.assertFalse(list(Path(tmp).iterdir()))

    @patch("smoke.time.sleep")
    def test_full_sequence_performs_only_safe_navigation(self, _):
        with tempfile.TemporaryDirectory() as tmp:
            screens = [screen("Connecting")] + captures(intro(1), intro(2), intro(3), login(), create(), login())
            screens += [login()] + captures(intro(3), intro(2), intro(1), login())
            screens += [login()] + captures(create(), login(), create(), login(), intro(3), login())
            app = driver(Path(tmp), screens)
            with patch("builtins.print"):
                app.run()
                self.assertEqual(len(app.shots), 6)
                self.assertEqual(app.shots[-1], "06-sign-in-restored.png")
                app.run_extended()
                self.assertEqual(len(app.shots), 10)
                app.run_navigation()
            self.assertEqual(len(app.shots), 16)
            self.assertEqual(app.shots[-1], "16-sign-in-final.png")
            self.assertEqual(len(list(Path(tmp).glob("*.png"))), 16)
            back = "input keyevent KEYCODE_BACK"
            next_button = "input tap 455 340"
            final_button = "input tap 455 340"
            switch = "input tap 455 740"
            header = "input tap 455 440"
            self.assertEqual(inputs(app), [
                next_button, "input tap 455 440", final_button, switch, back,
                header, back, "input tap 455 540", "input tap 455 540",
                switch, switch, switch, header, back, final_button,
            ])
            self.assertEqual(sum("RECORD_AUDIO" in c.args[0] for c in app.shell.call_args_list), 3)

    def test_rejected_autofill_cannot_leak_into_artifacts_or_logs(self):
        with tempfile.TemporaryDirectory() as tmp:
            private = "private@example.org"
            populated = login()
            populated[-1][2]["text"] = private

            def run(app):
                app.screen = Mock(return_value=populated)
                app.adb = Mock()
                app.checkpoint("sign-in", LOGIN)

            with patch.object(Smoke, "run", run), patch("sys.argv", ["smoke.py", "--output", tmp]), \
                    patch("sys.stderr") as stderr:
                self.assertEqual(main(), 1)
            self.assertNotIn(private, str(stderr.mock_calls))
            self.assertEqual([path.name for path in Path(tmp).iterdir()], ["summary.json"])
            text = (Path(tmp) / "summary.json").read_text()
            self.assertNotIn(private, text)
            self.assertEqual(json.loads(text), {
                "scope": "signed-out-entry", "passed": False, "stage": "sign-in",
                "failure": "expected empty, unfocused account fields", "screenshots": []
            })

    def test_extension_interrupted_after_original_proof(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "summary.json"

            def original(app):
                app.shots = ["%02d.png" % i for i in range(1, 7)]

            def fail(app):
                prior = json.loads(path.read_text())
                self.assertEqual(prior["scope"], "signed-out-entry")
                self.assertTrue(prior["corePassed"])
                self.assertEqual(prior["extended"], "running")
                self.assertFalse(prior["passed"])
                self.assertEqual(len(prior["screenshots"]), 6)
                app.step = "login-header-back"
                raise Failure("app exited or restarted")

            with patch.object(Smoke, "run", original), patch.object(Smoke, "run_extended", fail), \
                    patch("sys.argv", ["smoke.py", "--output", tmp, "--extended"]), patch("sys.stderr"):
                self.assertEqual(main(), 1)
            summary = json.loads(path.read_text())
            self.assertTrue(summary["corePassed"])
            self.assertFalse(summary["passed"])
            self.assertEqual(summary["extended"], "failed")
            self.assertEqual(summary["stage"], "login-header-back")
            self.assertEqual(len(summary["screenshots"]), 6)


if __name__ == "__main__":
    unittest.main()
