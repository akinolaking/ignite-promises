#!/usr/bin/env python3
"""Check signed-out Promises navigation on a fresh, unlocked API 35 emulator."""
import argparse
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

PACKAGE = "com.onenetservers.ignitepromises"
SCENES = ("Introduction 1 of 3", "Introduction 2 of 3", "Introduction 3 of 3")
LOGIN = "Welcome back"
CREATE = "You must be 16 or older to join."
EMAIL = "Email address"
AGE = "Your age"
PLACEHOLDERS = {EMAIL: "you@example.com", AGE: "Age in years"}
PROVIDERS = ("Continue with Google", "Continue with email")
# Keep actions separate from controls that only need to be visible. The runner
# may open a blank form or change screens, never submit or select a provider.
ROUTES = {
    SCENES[0]: ("Next", "Sign in", "Skip"),
    SCENES[1]: ("Next", "Back", "Skip"),
    SCENES[2]: ("Sign in", "Back"),
    LOGIN: ("Create an account", "Back"),
    CREATE: ("Sign in", "Back"),
}
COPY = {
    SCENES[0]: ("Welcome to", "Promises."),
    SCENES[1]: ("Track your feelings.", "See what changes."),
    SCENES[2]: ("Find comfort in", "God's promises", "through Scripture", "prayer and music."),
    LOGIN: ("Sign in to continue your journey.", "Don't have an account?"),
    CREATE: ("Create an account", "Already have an account?"),
}


class Failure(Exception):
    """Only fixed messages can enter the CI summary."""


def nodes(raw):
    start, end = raw.find(b"<hierarchy"), raw.rfind(b"</hierarchy>")
    if start < 0 or end < 0:
        return []
    try:
        tree = ET.fromstring(raw[start:end + len(b"</hierarchy>")])
    except ET.ParseError:
        return []
    result = []
    for node in tree.iter("node"):
        if node.get("package") != PACKAGE:
            continue
        bounds = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.get("bounds", ""))
        if not bounds:
            continue
        x, y, right, bottom = map(int, bounds.groups())
        if x >= right or y >= bottom:
            continue
        labels = [" ".join(node.get(k, "").split()).replace("’", "'") for k in ("text", "content-desc")]
        result.append((labels, ((x + right) // 2, (y + bottom) // 2), node.attrib))
    return result


def find(screen, label, action=False):
    if action:
        # A title, a disabled button or a longer provider name may contain
        # the same words. Require exactly one enabled, clickable control.
        matches = [point for texts, point, attrs in screen if label in texts
                   and attrs.get("clickable") == "true" and attrs.get("enabled") == "true"
                   and attrs.get("class") != "android.widget.EditText"]
        return matches[0] if len(matches) == 1 else None
    for texts, point, _ in screen:
        if label in texts:
            return point
    for texts, point, _ in screen:
        if any(re.search(r"(?<!\w)" + re.escape(label) + r"(?!\w)", value, re.I) for value in texts):
            return point
    return None


def public_fields(screen):
    """Reject profile, verification, autofilled or obsolete guest screens."""
    fields = set()
    for texts, _, attrs in screen:
        name = None
        editable = attrs.get("class") == "android.widget.EditText"
        if attrs.get("password") == "true":
            raise Failure("unexpected sensitive field")
        if editable:
            name = texts[1] or attrs.get("hint", "")
            if name not in PLACEHOLDERS:
                name = next((key for key, hint in PLACEHOLDERS.items()
                             if hint in (texts[0], attrs.get("hint")) and not texts[1]), "")
            if (name not in PLACEHOLDERS or name in fields or attrs.get("enabled") != "true"
                    or attrs.get("text", "") not in ("", PLACEHOLDERS[name])
                    or attrs.get("focused") == "true"):
                raise Failure("expected empty, unfocused account fields")
            fields.add(name)
        for text in texts:
            if "@" in text and not (editable and text == PLACEHOLDERS.get(name)):
                raise Failure("unexpected personal information")
            if re.search(r"\b(guest|continue offline|without (an account|signing in)|facebook|check in|"
                         r"sign out|today so far|join session|my journey|check your email|"
                         r"resend code|password|verification code)\b", text, re.I):
                raise Failure("unexpected screen before authentication")
            if text in ("Today", "Bible", "Journey", "You") and attrs.get("clickable") == "true":
                raise Failure("member navigation visible before authentication")
    return fields


def verify(screen, view):
    fields = public_fields(screen)
    expected = {EMAIL, AGE} if view == CREATE else {EMAIL} if view == LOGIN else set()
    if fields != expected:
        raise Failure("account fields do not match the expected screen")
    if not all(find(screen, label) for label in (view,) + COPY[view]):
        raise Failure("expected screen text missing")
    controls = ROUTES[view] + (PROVIDERS if expected else ())
    for texts, _, attrs in screen:
        if attrs.get("clickable") != "true" or attrs.get("class") == "android.widget.EditText":
            continue
        # An extra button might offer entry without an account, even if its
        # wording has changed. Reject it before recording a successful gate.
        labels = set(filter(None, texts))
        if len(labels) != 1 or not labels.issubset(controls):
            raise Failure("unrecognized action on signed-out screen")
    points = [find(screen, label, True) for label in controls]
    if None in points or len(set(points)) != len(points):
        raise Failure("missing, disabled or ambiguous controls")
    if view == SCENES[2] and find(screen, "Skip"):
        raise Failure("last introduction must lead to sign-in")


class Smoke:
    def __init__(self, serial, output):
        self.serial, self.out = serial, output
        self.pid = None
        self.shots = []
        self.step = "emulator"
        self.temp = "/data/local/tmp/promises-" + secrets.token_hex(8) + ".xml"

    def adb(self, *args, optional=False, timeout=20):
        try:
            result = subprocess.run(["adb", "-s", self.serial, *args], stdout=subprocess.PIPE,
                                    stderr=subprocess.DEVNULL, timeout=timeout, check=False)
        except (OSError, subprocess.TimeoutExpired):
            if optional:
                return b""
            raise Failure("adb unavailable or timed out") from None
        if result.returncode and not optional:
            raise Failure("adb command failed")
        return result.stdout

    def shell(self, command, **kwargs):
        return self.adb("shell", command, **kwargs).decode(errors="ignore").strip()

    def alive(self):
        if self.shell("pidof " + PACKAGE, optional=True) != self.pid:
            raise Failure("app exited or restarted")
        # Restrict to this process and crash buffer. Never print crash details.
        crash = self.adb("logcat", "-b", "crash", "-d", "--pid=" + self.pid)
        if re.search(rb"FATAL EXCEPTION|Fatal signal|Abort message|backtrace:", crash, re.I):
            raise Failure("fatal Android crash")

    def screen(self):
        self.alive()
        cmd = (f"uiautomator dump {self.temp} >/dev/null 2>&1 && cat {self.temp}; "
               f"rm -f {self.temp}")
        return nodes(self.adb("shell", cmd, optional=True, timeout=16))

    def wait(self, view, timeout=25):
        until = time.monotonic() + timeout
        while time.monotonic() < until:
            screen = self.screen()
            public_fields(screen)
            if find(screen, view):
                verify(screen, view)
                return screen
            time.sleep(.32)
        raise Failure("expected screen did not appear")

    def guard(self):
        self.foreground()
        if self.keyboard():
            raise Failure("keyboard blocks safe navigation or capture")

    def navigate(self, screen, view, label):
        verify(screen, view)
        if label == "Android Back":
            if view == SCENES[0]:
                raise Failure("unexpected Back at first introduction")
            command = "input keyevent KEYCODE_BACK"
        else:
            if label not in ROUTES[view]:
                raise Failure("action outside signed-out navigation")
            point = find(screen, label, True)
            command = "input tap %d %d" % point
        self.guard()
        self.shell(command)
        time.sleep(.35)

    def checkpoint(self, name, view, action=None, timeout=25):
        self.step = name
        self.wait(view, timeout)
        self.guard()
        png = self.adb("exec-out", "screencap", "-p")
        if not png.startswith(b"\x89PNG\r\n\x1a\n") or not png.endswith(b"IEND\xaeB\x60\x82"):
            raise Failure("invalid screenshot")
        # Keep PNG bytes in memory until the same blank screen, package,
        # keyboard and process are rechecked. Never persist a UI tree.
        screen = self.screen()
        verify(screen, view)
        self.guard()
        filename = f"{len(self.shots)+1:02d}-{name}.png"
        (self.out / filename).write_bytes(png)
        self.shots.append(filename)
        print("PASS", name, flush=True)
        if action:
            self.navigate(screen, view, action)

    def foreground(self):
        self.alive()
        focus = self.shell("dumpsys window windows | grep -m 1 mCurrentFocus", optional=True)
        app = re.compile(r"(?<![\w.])" + re.escape(PACKAGE) + r"(?=/|\s|\}|$)")
        if not app.search(focus):
            focus = self.shell("dumpsys window | grep -m 1 mCurrentFocus", optional=True)
        if not app.search(focus):
            raise Failure("Promises is not in foreground")

    def check_mic(self):
        # Never grant, revoke or interact with a system permission dialog.
        permission = self.shell("dumpsys package " + PACKAGE +
                                " | grep -F 'android.permission.RECORD_AUDIO: granted='", optional=True)
        states = re.findall(r"android\.permission\.RECORD_AUDIO: granted=(true|false)\b", permission)
        if not states or "true" in states:
            raise Failure("expected ungranted microphone permission")

    def keyboard(self):
        status = self.shell("dumpsys input_method | grep 'mInputShown='")
        flags = re.findall(r"\bmInputShown=(true|false)\b", status)
        if not flags:
            raise Failure("could not verify keyboard state")
        return "true" in flags

    def start(self):
        if not re.fullmatch(r"emulator-\d+", self.serial):
            raise Failure("requires an emulator serial")
        for key, expected in (("ro.kernel.qemu", "1"), ("ro.build.version.sdk", "35"),
                              ("ro.product.cpu.abi", "x86_64"), ("sys.boot_completed", "1")):
            if self.shell("getprop " + key) != expected:
                raise Failure("requires a booted API 35 x86_64 emulator")
        flags = self.shell("dumpsys package " + PACKAGE + " | grep -m1 -E 'flags=\\[|pkgFlags=\\['")
        if "HAS_CODE" not in flags or "DEBUGGABLE" in flags:
            raise Failure("expected installed release APK")
        if self.shell("pidof " + PACKAGE, optional=True):
            raise Failure("app already running, use a fresh emulator")
        self.check_mic()
        sizes = re.findall(r"(\d+)x(\d+)", self.shell("wm size"))
        if not sizes:
            raise Failure("display dimensions missing")
        width, height = map(int, sizes[-1])
        if not 0 < width < height:
            raise Failure("expected portrait display")
        self.step = "first-launch"
        self.shell("am start -W -n " + PACKAGE + "/.MainActivity", timeout=60)
        self.pid = self.shell("pidof " + PACKAGE, optional=True)
        if not self.pid.isdigit():
            raise Failure("app failed to launch")

    def run(self):
        self.start()
        self.checkpoint("welcome-1", SCENES[0], "Next", timeout=75)
        self.checkpoint("welcome-2", SCENES[1], "Next")
        self.checkpoint("welcome-3", SCENES[2], "Sign in")
        self.checkpoint("sign-in", LOGIN, "Create an account")
        self.checkpoint("create-account", CREATE, "Android Back")
        self.checkpoint("sign-in-restored", LOGIN)
        self.check_mic()
        self.alive()

    def run_extended(self):
        self.step = "login-header-back"
        self.navigate(self.wait(LOGIN), LOGIN, "Back")
        self.checkpoint("back-to-welcome-3", SCENES[2], "Android Back")
        self.checkpoint("back-to-welcome-2", SCENES[1], "Back")
        self.checkpoint("back-to-welcome-1", SCENES[0], "Skip")
        self.checkpoint("skip-to-sign-in", LOGIN)
        self.check_mic()
        self.alive()

    def run_navigation(self):
        self.step = "reopen-registration"
        self.navigate(self.wait(LOGIN), LOGIN, "Create an account")
        self.checkpoint("account-switch", CREATE, "Sign in")
        self.checkpoint("account-switch-return", LOGIN, "Create an account")
        self.checkpoint("registration-header-back", CREATE, "Back")
        self.checkpoint("sign-in-android-back", LOGIN, "Android Back")
        self.checkpoint("last-introduction", SCENES[2], "Sign in")
        self.checkpoint("sign-in-final", LOGIN)
        self.check_mic()
        self.alive()


def report(test, failure, extended, core_passed, running=False):
    summary = dict(scope="signed-out-entry", passed=failure is None and not running, stage=test.step,
                   failure=failure, screenshots=test.shots)
    if extended:
        summary["corePassed"] = core_passed
        summary["extended"] = ("running" if running else "not-started" if not core_passed
                               else "failed" if failure else "passed")
    pending = test.out / "summary.tmp"
    pending.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    pending.replace(test.out / "summary.json")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--serial", default=os.getenv("ANDROID_SERIAL", "emulator-5554"))
    parser.add_argument("--output", type=Path, default=Path("artifacts/android-smoke"))
    parser.add_argument("--extended", action="store_true", help="also check Back through the introductions and Skip to sign-in")
    parser.add_argument("--navigation", action="store_true", help="also check the account switch, header and Android Back controls")
    args = parser.parse_args()
    if args.navigation and not args.extended:
        parser.error("--navigation requires --extended")
    args.output.mkdir(parents=True, exist_ok=True)
    if any(args.output.iterdir()):
        parser.error("use a new or empty output directory")
    test = Smoke(args.serial, args.output)
    failure = None
    core_passed = False
    try:
        test.run()
        core_passed = True
        if args.extended:
            report(test, None, True, True, running=True)
            test.run_extended()
        if args.navigation:
            test.run_navigation()
    except Failure as error:
        failure = str(error)
    except Exception:
        failure = "unexpected runner error"
    finally:
        if test.pid:
            test.shell("rm -f " + test.temp, optional=True)
    report(test, failure, args.extended, core_passed)
    if failure:
        print("FAIL", test.step, failure, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
