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
SCENES = ("Introduction 1 of 3", "Introduction 2 of 3", "Introduction 3 of 3")
TODAY = "How are you feeling?"
EMPTY_JOURNEY = "Choose a feeling to start your Journey."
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
    # Prefer an exact accessible name over an incidental reference in a hint.
    exact = False
    for texts, point, attrs in screen:
        if label in texts:
            exact = True
            if not action or attrs.get("enabled") != "false":
                return point
    if exact or (action and label in ("Next", "Sign in", "Continue", "Continue as guest")):
        return None
    for texts, point, attrs in screen:
        if action and attrs.get("enabled") == "false":
            continue
        if any(re.search(r"(?<!\w)" + re.escape(label) + r"(?!\w)", value, re.I) for value in texts):
            return point
    return None


MAIN_SECTIONS = ("Today", "Bible", "Journey", "You")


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
        any(value == label or value.startswith((label + ",", label + " ", label + ".")) for value in texts)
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
        self.foreground()
        self.shell("input tap %d %d" % point)
        time.sleep(.35)

    def tab(self, screen, name):
        if not all(main_section(screen, label) for label in MAIN_SECTIONS):
            raise Failure("main menu labels changed across sections")
        self.foreground()
        self.shell("input tap %d %d" % main_section(screen, name))
        time.sleep(.35)

    def swipe(self):
        self.foreground()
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
        app = re.compile(r"(?<![\w.])" + re.escape(PACKAGE) + r"(?=/|\s|\}|$)")
        if not app.search(focus):
            focus = self.shell("dumpsys window | grep -m 1 mCurrentFocus", optional=True)
        if not app.search(focus):
            raise Failure("guest app is not in foreground")

    def check_mic(self):
        # Never grant, revoke or interact with a system permission dialog.
        permission = self.shell("dumpsys package " + PACKAGE +
                                " | grep -F 'android.permission.RECORD_AUDIO: granted='", optional=True)
        states = re.findall(r"android\.permission\.RECORD_AUDIO: granted=(true|false)\b", permission)
        if not states or "true" in states:
            raise Failure("expected ungranted microphone permission")

    def use_typing_fallback(self):
        gate = self.wait("Type instead")
        messages = ("Sign in to use voice", "Voice isn't available on this account")
        if (not any(find(gate, label) for label in messages)
                or find(gate, "Tap to speak") or find(gate, "Finish recording")):
            raise Failure("guest microphone gate missing")
        self.check_mic()
        self.tap(self.reveal(gate, "Type instead"), "Type instead")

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
        self.check_mic()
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
        for number, label in enumerate(SCENES, 1):
            screen = self.wait(label, 75 if number == 1 else 25)
            self.capture("welcome-" + str(number))
            self.tap(screen, "Next" if number < 3 else "Sign in")
        screen = self.wait("Welcome back")
        self.tap(self.reveal(screen, "Continue as guest"), "Continue as guest")
        self.step = "first-guest-journey"
        self.tab(self.wait(TODAY), "Journey")
        self.tab(self.wait(EMPTY_JOURNEY), "Today")
        self.step = "today"
        screen = self.wait(TODAY)
        if not find(screen, "Read & pray") or not main_section(screen, "Today"):
            raise Failure("fresh Today missing")
        self.capture("today")
        self.tap(screen, "Check in")
        self.step = "typing"
        screen = self.wait("How are you feeling today")
        if not find(screen, "Choose feelings", True):
            raise Failure("feeling picker missing")
        self.tap(self.reveal(screen, "Type it out"), "Type it out")
        screen = self.write_synthetic(self.wait("Your words"), draft=True)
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
        screen = self.wait("See my Promise", action=True)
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

    def write_synthetic(self, screen, prayer=False, draft=False):
        # Never pass UI data to a shell command, even when replacing a default.
        value = DRAFT if draft else PRAYER if prayer else REFLECTION
        title = "Your words" if draft else "Edit your prayer" if prayer else "What stands out"
        fields = [(p, a) for _, p, a in screen if a.get("class") == "android.widget.EditText"]
        if len(fields) != 1 or fields[0][1].get("password") == "true":
            raise Failure("expected a single guest input")
        point, attrs = fields[0]
        if attrs.get("focused") != "true":
            self.foreground()
            self.shell("input tap %d %d" % point)
            time.sleep(.75)
            screen = self.wait(title)
        active = [a for _, _, a in screen if a.get("class") == "android.widget.EditText"]
        if (len(active) != 1 or active[0].get("focused") != "true" or active[0].get("password") == "true"
                or not find(screen, title)):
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
        self.tap(self.wait("See my Promise", action=True), "See my Promise")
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
        if not all(find(screen, key) for key in ("History", "Your first check-in", "Worried")):
            raise Failure("guest Journey entry missing")
        self.capture("guest-journey")
        self.tap(screen, "Worried")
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
        self.tab(self.wait("Your first check-in"), "You")
        screen = self.wait("Your space")
        if not find(screen, "Save a copy of this session") or find(screen, "Sign out"):
            raise Failure("expected guest account controls")
        screen = self.reveal(self.reveal(screen, "Personal settings"), "3 days")
        self.tap(screen, "3 days")
        screen = self.reveal(self.wait("Weekly goal"), "Apply for this session")
        self.capture("guest-settings")
        self.tap(screen, "Apply for this session")
        screen = self.wait(TODAY)
        if not main_section(screen, "Today"):
            raise Failure("settings did not return to Today")
        self.tab(screen, "You")
        screen = self.reveal(self.wait("Your space"), "3 days")
        if not any("3 days" in texts and attrs.get("checked") == "true" for texts, _, attrs in screen):
            raise Failure("the new weekly goal was not retained")
        self.capture("guest-goal-applied")
        self.tab(screen, "Today")
        self.alive()

    def run_navigation(self):
        self.step = "main-menu"
        screen = self.wait(TODAY)
        for name, heading in (("Journey", "Your first check-in"), ("Bible", "Psalm 46"),
                              ("You", "Your space"), ("Today", TODAY)):
            self.tab(screen, name)
            screen = self.wait(heading)
            self.capture("main-menu-" + name.lower())
        self.tap(self.reveal(screen, "Music"), "Music")
        library = self.wait("Promises music")
        if any(main_section(library, label) for label in MAIN_SECTIONS) or not find(library, "Listen offline"):
            raise Failure("expected focused music library")
        self.tap(library, "Back")
        screen = self.wait(TODAY)

        for use_system_back in (False, True):
            self.step = "voice-fallback-system-back" if use_system_back else "voice-fallback-header-back"
            self.tap(screen, "Check in")
            screen = self.wait("Choose feelings")
            self.tap(self.reveal(screen, "Use voice"), "Use voice")
            self.use_typing_fallback()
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
            self.wait("Choose feelings")
            self.shell("input keyevent KEYCODE_BACK")
            screen = self.wait(TODAY)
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
