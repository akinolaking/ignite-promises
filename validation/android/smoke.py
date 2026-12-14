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
PRAYER = "Jesus help me trust you Amen"
REFLECTION = "I can make time for prayer"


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


MAIN_SECTIONS = ("Today", "Journey", "Listen", "You")


def main_section(screen, label):
    # Match the native tab's complete accessibility label. Headings and cards
    # can also contain words such as Today and Journey.
    for texts, point, attrs in screen:
        if texts[1] == label and attrs.get("clickable") == "true" and attrs.get("enabled") != "false":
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
        self.foreground()
        if self.keyboard():
            raise Failure("capture blocked outside the guest app")
        png = self.adb("exec-out", "screencap", "-p")
        if not png.startswith(b"\x89PNG\r\n\x1a\n") or not png.endswith(b"IEND\xaeB\x60\x82"):
            raise Failure("invalid screenshot")
        filename = f"{len(self.shots)+1:02d}-{name}.png"
        (self.out / filename).write_bytes(png)
        self.shots.append(filename)
        print("PASS", name, flush=True)

    def foreground(self):
        self.alive()
        focus = self.shell("dumpsys window windows | grep -m 1 mCurrentFocus", optional=True)
        if PACKAGE not in focus:
            focus = self.shell("dumpsys window | grep -m 1 mCurrentFocus", optional=True)
        if PACKAGE not in focus:
            raise Failure("guest app is not in foreground")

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

    def hide_keyboard(self, screen, expected):
        if self.keyboard():
            self.foreground()
            self.shell("input keyevent KEYCODE_BACK")
            time.sleep(.65)
            screen = self.wait(expected)
        if self.keyboard():
            raise Failure("keyboard still open")
        return screen

    def write_synthetic(self, screen, prayer=False):
        # Never pass UI data to a shell command, even when replacing a default.
        value = PRAYER if prayer else REFLECTION
        fields = [(p, a) for _, p, a in screen if a.get("class") == "android.widget.EditText"]
        if len(fields) != 1 or fields[0][1].get("password") == "true":
            raise Failure("expected a single guest input")
        point, attrs = fields[0]
        if attrs.get("focused") != "true":
            self.foreground()
            self.shell("input tap %d %d" % point)
            time.sleep(.75)
            screen = self.wait("Edit your prayer" if prayer else "What stands out")
        if not any(a.get("class") == "android.widget.EditText" and a.get("focused") == "true"
                   and a.get("password") != "true" for _, _, a in screen):
            raise Failure("guest input lost focus")
        self.foreground()
        if prayer:
            self.shell("input keycombination KEYCODE_CTRL_LEFT KEYCODE_A")
        self.shell("input text " + value.replace(" ", "%s"))
        screen = self.hide_keyboard(self.wait(value), value)
        if not any(a.get("class") == "android.widget.EditText" and a.get("text") == value
                   for _, _, a in screen):
            raise Failure("synthetic text did not match exactly")
        return screen

    def run_extended(self):
        self.step = "repeat-guest-checkin"
        screen = self.wait(DRAFT)
        self.tap(screen, "Find my feeling")
        screen = self.wait("What feels closest")
        if cards(screen) != set(CARDS):
            raise Failure("repeat suggestions missing")
        self.tap(screen, "Worried")
        self.tap(self.reveal(self.wait("Worried"), "See my Promise"), "See my Promise")
        screen = self.reveal(self.wait("Make a card", 45), "Edit prayer")

        self.step = "editor-cancel"
        self.tap(screen, "Edit prayer")
        sheet = self.hide_keyboard(self.wait("Edit your prayer"), "Edit your prayer")
        if not find(sheet, "Close editor") or not find(sheet, "Use my words"):
            raise Failure("editor sheet incomplete")
        self.capture("editor")
        self.tap(sheet, "Cancel")
        screen = self.wait("Edit prayer")
        if not find(screen, "Guided prayer") or find(screen, "Edit your prayer"):
            raise Failure("cancel did not restore guided prayer")

        self.step = "editor-back"
        self.tap(screen, "Edit prayer")
        self.write_synthetic(self.wait("Edit your prayer"), prayer=True)
        self.foreground()
        self.shell("input keyevent KEYCODE_BACK")
        prompt = self.wait("Discard prayer edits")
        if not find(prompt, "Keep editing"):
            raise Failure("no safe return to prayer editor")
        self.capture("editor-back-guard")
        self.tap(prompt, "Keep editing")
        sheet = self.hide_keyboard(self.wait("Edit your prayer"), "Edit your prayer")
        if not find(sheet, PRAYER):
            raise Failure("Back lost unsaved prayer")

        self.step = "editor-apply"
        self.tap(sheet, "Use my words")
        screen = self.wait("Your own words")
        if not find(screen, PRAYER) or find(screen, "Edit your prayer"):
            raise Failure("edited prayer not applied")
        self.capture("edited-prayer")
        self.step = "guest-reflection"
        screen = self.reveal(screen, "Write a reflection")
        if not find(screen, "Keep for this session"):
            raise Failure("guest-only save unavailable")
        self.tap(screen, "Write a reflection")
        screen = self.wait("What stands out")
        if not find(screen, "140 characters") or not find(screen, "Keep for this session"):
            raise Failure("expected Free guest reflection")
        screen = self.write_synthetic(screen)
        if not find(screen, str(len(REFLECTION)) + " / 140 characters"):
            raise Failure("reflection counter mismatch")
        self.capture("guest-reflection")
        self.tap(screen, "Keep for this session")

        self.step = "guest-journey"
        screen = self.wait("Saved on this device until you close the app")
        if not all(find(screen, key) for key in ("Your days", "Last 30 days", "Psalm 46:1", "Reflection")):
            raise Failure("guest Journey entry missing")
        self.capture("guest-journey")
        self.tap(screen, "Psalm 46:1")
        screen = self.reveal(self.wait("Make a card", 45), "Edit prayer")
        if not find(screen, "Your own words") or not find(screen, PRAYER):
            raise Failure("Journey lost the edited prayer")
        self.capture("reopened-prayer")
        self.tap(self.reveal(screen, "Read reflection"), "Read reflection")
        screen = self.wait("What stands out")
        if not find(screen, REFLECTION):
            raise Failure("Journey lost the reflection")
        self.capture("reopened-reflection")
        self.shell("input keyevent KEYCODE_BACK")
        self.wait("Make a card")
        self.shell("input keyevent KEYCODE_BACK")

        self.step = "guest-settings"
        self.wait("Your days")
        self.shell("input keyevent KEYCODE_BACK")
        # The avatar has an explicit label, unlike Android's icon+text tab.
        self.tap(self.wait("Your account"), "Your account")
        screen = self.reveal(self.wait("Personal settings"), "3 days")
        self.tap(screen, "3 days")
        screen = self.reveal(self.wait("Weekly goal"), "Apply for this session")
        self.capture("guest-settings")
        self.tap(screen, "Apply for this session")
        screen = self.wait("1 of 3 days")
        if not find(screen, "How is your heart today"):
            raise Failure("settings did not return to Today")
        self.capture("guest-goal-applied")
        self.alive()

    def run_navigation(self):
        self.step = "main-menu"
        screen = self.wait("How is your heart today")
        for name, heading in (("Journey", "Your days"), ("Listen", "Songs for today"),
                              ("You", "Your space"), ("Today", "How is your heart today")):
            if not all(main_section(screen, label) for label in MAIN_SECTIONS):
                raise Failure("main menu labels changed across sections")
            point = main_section(screen, name)
            self.shell("input tap %d %d" % point)
            screen = self.wait(heading)
            self.capture("main-menu-" + name.lower())

        for use_system_back in (False, True):
            self.step = "voice-fallback-system-back" if use_system_back else "voice-fallback-header-back"
            self.tap(self.reveal(screen, "Use voice"), "Use voice")
            self.tap(self.reveal(self.wait("Type instead"), "Type instead"), "Type instead")
            screen = self.wait("Your words")
            if not any(attrs.get("class") == "android.widget.EditText" for _, _, attrs in screen):
                raise Failure("voice fallback did not open typing")
            if any(main_section(screen, label) for label in MAIN_SECTIONS):
                raise Failure("main menu intruded into the focused editor")
            if use_system_back:
                if self.keyboard():
                    self.shell("input keyevent KEYCODE_BACK")
                    self.wait("Find my feeling")
                self.shell("input keyevent KEYCODE_BACK")
            else:
                self.tap(screen, "Back")
            screen = self.wait("How is your heart today")
            if not main_section(screen, "Today"):
                raise Failure("voice fallback returned to a check-in instead of Today")
            self.capture(self.step)


def report(test, failure, extended, core_passed, running=False):
    summary = dict(passed=failure is None and not running, stage=test.step,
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
    parser.add_argument("--extended", action="store_true", help="also edit a prayer, save a guest reflection and apply a weekly goal")
    parser.add_argument("--navigation", action="store_true", help="also check the native menu and both Back controls after the extended guest flow")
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
