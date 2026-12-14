#!/usr/bin/env python3
"""Guest-only Promises check on a fresh, unlocked API 35 emulator."""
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
DRAFT = "I am very worried"
CARDS = ("Worried", "Overwhelmed", "Uncertain", "Tired")
SCENES = ("Come as you are.", "A quiet moment.", "Take it with you.")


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
    for texts, point, attrs in screen:
        if action and attrs.get("enabled") == "false":
            continue
        if any(re.search(r"(?<!\w)" + re.escape(label) + r"(?!\w)", value, re.I) for value in texts):
            return point
    return None


def cards(screen):
    # Android merges the hint and label into the checkbox content description.
    return {label for label in CARDS if any(
        any(value == label or value.startswith((label + ",", label + " ")) for value in texts)
        for texts, _, _ in screen)}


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

    def wait(self, label, timeout=25, action=False):
        until = time.monotonic() + timeout
        while time.monotonic() < until:
            screen = self.screen()
            if find(screen, label, action):
                return screen
            time.sleep(.32)
        raise Failure("expected screen or control did not appear")

    def tap(self, screen, label):
        point = find(screen, label, True)
        if not point:
            raise Failure("required button missing or disabled")
        self.shell("input tap %d %d" % point)
        time.sleep(.35)

    def swipe(self):
        x = self.width // 2
        self.shell(f"input swipe {x} {int(self.height*.73)} {x} {int(self.height*.39)} 420")
        time.sleep(.4)

    def reveal(self, screen, label):
        for attempt in range(6):
            if not screen:
                raise Failure("no app window during scroll")
            point = find(screen, label, True)
            if point and point[1] < self.height * .91:
                return screen
            if attempt == 5:
                if point:
                    return screen
                break
            self.swipe()
            screen = self.screen()
        raise Failure("control not found while scrolling")

    def capture(self, name):
        # Avoid the launcher, the keyboard, notification panels and other apps.
        self.alive()
        focus = self.shell("dumpsys window windows | grep -m 1 mCurrentFocus", optional=True)
        if PACKAGE not in focus:
            focus = self.shell("dumpsys window | grep -m 1 mCurrentFocus", optional=True)
        if PACKAGE not in focus or self.keyboard():
            raise Failure("capture blocked outside the guest app")
        png = self.adb("exec-out", "screencap", "-p")
        if not png.startswith(b"\x89PNG\r\n\x1a\n") or not png.endswith(b"IEND\xaeB\x60\x82"):
            raise Failure("invalid screenshot")
        filename = f"{len(self.shots)+1:02d}-{name}.png"
        (self.out / filename).write_bytes(png)
        self.shots.append(filename)
        print("PASS", name, flush=True)

    def keyboard(self):
        return self.shell("dumpsys input_method | grep -q 'mInputShown=true' && echo yes || echo no") == "yes"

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
        sizes = re.findall(r"(\d+)x(\d+)", self.shell("wm size"))
        if not sizes:
            raise Failure("display dimensions missing")
        self.width, self.height = map(int, sizes[-1])
        self.step = "first-launch"
        self.shell("am start -W -n " + PACKAGE + "/.MainActivity", timeout=60)
        self.pid = self.shell("pidof " + PACKAGE, optional=True)
        if not self.pid.isdigit():
            raise Failure("app failed to launch")

    def run(self):
        self.start()
        self.step = "onboarding"
        # Scenes can auto-advance after 5.4s. Disable animations on the CI AVD
        # for deterministic manual navigation; rewind if startup took longer.
        screen = self.wait("Promises", 75)
        if not any(find(screen, title) for title in SCENES):
            screen = self.wait("of 3")
        for _ in range(2):
            if find(screen, SCENES[0]):
                break
            if not find(screen, "Previous scene"):
                raise Failure("first-use welcome missing")
            self.tap(screen, "Previous scene")
            screen = self.wait("Next")
        for index, title in enumerate(SCENES):
            if not find(screen, title):
                screen = self.wait(title)
            self.capture("welcome-" + str(index + 1))
            self.tap(screen, "Next" if index < 2 else "Begin")
            screen = self.wait(SCENES[index+1] if index < 2 else "Check in")
        self.step = "today"
        if not find(screen, "How is your heart today"):
            raise Failure("Today heading missing")
        self.capture("today")
        self.tap(screen, "Check in")
        self.step = "typing"
        screen = self.reveal(self.wait("How is your heart today"), "Describe how I feel")
        self.tap(screen, "Describe how I feel")
        screen = self.wait("Your words")
        field = next((p for _, p, attrs in screen if attrs.get("class") == "android.widget.EditText"), None)
        if field is None:
            raise Failure("text input missing")
        self.shell("input tap %d %d" % field)
        time.sleep(.75)
        self.shell("input text " + DRAFT.replace(" ", "%s"))
        screen = self.wait(DRAFT)
        if self.keyboard():
            self.shell("input keyevent KEYCODE_BACK")
            time.sleep(.6)
            screen = self.wait(DRAFT)
        screen = self.reveal(screen, "Find my feeling")
        self.capture("synthetic-checkin")
        self.tap(screen, "Find my feeling")
        self.step = "four-choices"
        screen = self.wait("What feels closest")
        checkboxes = [a for _, _, a in screen if a.get("checkable") == "true" or a.get("class") == "android.widget.CheckBox"]
        if (cards(screen) != set(CARDS) or len({find(screen, label) for label in CARDS}) != 4
                or (checkboxes and len(checkboxes) != 4) or find(screen, "Name it in your words")):
            raise Failure("expected four distinct feeling cards on a tall display")
        self.capture("four-choices")
        self.tap(screen, "Worried")
        screen = self.reveal(self.wait("Worried"), "See my Promise")
        self.tap(screen, "See my Promise")
        self.step = "reading"
        screen = self.wait("Psalm 46:1", 45)
        if not find(screen, "Make a card") or not find(screen, "God is our refuge"):
            raise Failure("expected first reading missing")
        self.capture("reading")
        self.step = "prayer"
        screen = self.reveal(screen, "Edit prayer")
        if not find(screen, "Guided prayer") or not find(screen, "Amen"):
            raise Failure("guided prayer missing")
        self.capture("prayer")
        self.step = "system-back"
        self.shell("input keyevent KEYCODE_BACK")
        screen = self.wait("What feels closest")
        if cards(screen) != set(CARDS):
            raise Failure("suggestions lost on Back")
        self.capture("restored-choices")
        self.shell("input keyevent KEYCODE_BACK")
        self.wait(DRAFT)
        self.capture("restored-draft")
        self.alive()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--serial", default=os.getenv("ANDROID_SERIAL", "emulator-5554"))
    parser.add_argument("--output", type=Path, default=Path("artifacts/android-smoke"))
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    if any(args.output.iterdir()):
        parser.error("use a new or empty output directory")
    test = Smoke(args.serial, args.output)
    failure = None
    try:
        test.run()
    except Failure as error:
        failure = str(error)
    except Exception:
        failure = "unexpected runner error"
    finally:
        if test.pid:
            test.shell("rm -f " + test.temp, optional=True)
    summary = dict(passed=failure is None, stage=test.step, failure=failure, screenshots=test.shots)
    (args.output / "summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    if failure:
        print("FAIL", test.step, failure, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
