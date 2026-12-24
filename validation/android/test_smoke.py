"""Offline checks for the guest smoke driver. No device or credentials."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch
import xml.etree.ElementTree as ET

from smoke import Smoke, Failure, PACKAGE, CARDS, DRAFT, PRAYER, REFLECTION, main, nodes, find, cards, main_section


def screen(*labels):
    tree = ET.Element("hierarchy")
    for i, label in enumerate(labels):
        ET.SubElement(tree, "node", {
            "package":PACKAGE, "bounds":f"[10,{100+i*100}][900,{180+i*100}]",
            "text":label if i%2 else "", "content-desc":label if not i%2 else "",
            "enabled":"true", "class":"android.view.View"
        })
    return nodes(ET.tostring(tree)+b"\nUI hierarchy dumped")


def field(value, *labels, focused=True):
    result = screen(*labels)
    attrs = {"class":"android.widget.EditText","text":value,"focused":str(focused).lower()}
    return result + [([value, ""], (400, 740), attrs)]


def with_menu(*labels):
    return screen(*labels) + [(["", name], (80 + 120 * i, 1020),
                               {"clickable":"true","enabled":"true"})
                              for i, name in enumerate(("Today","Bible","Journey","You"))]


def shell(command, **kwargs):
    if "RECORD_AUDIO" in command:
        return "android.permission.RECORD_AUDIO: granted=false, flags=[]"
    return PACKAGE


class Checks(unittest.TestCase):
    @patch("smoke.time.sleep")
    def test_navigation_uses_only_tabs_and_both_back_controls(self, _):
        today = with_menu("How are you feeling?", "Music", "Check in")
        check = screen("Choose feelings","Use voice")
        self.assertEqual(main_section(today,"Journey"),(320,1020))
        self.assertIsNone(main_section(screen("Journey"),"Journey"))
        app = Smoke("emulator-5554",Path("."))
        app.width,app.height=1080,2400
        app.screen=Mock(side_effect=[today,with_menu("Your first check-in"),with_menu("Psalm 46"),
                                     with_menu("Your space"),today,
                                     screen("Promises music","Listen offline or share an instrumental in a gathering.","Back"),today,
                                     check,screen("Sign in to use voice.","Sign in","Type instead"),
                                     field("","Your words","Back"),check,today,
                                     check,screen("Voice isn’t available on this account.","Type instead"),
                                     field("","Your words","Back"),check,today])
        app.shell=Mock(side_effect=shell)
        app.alive=Mock()
        app.keyboard=Mock(return_value=False)
        app.capture=Mock()
        app.run_navigation()
        self.assertEqual(app.capture.call_count,6)
        self.assertIn("input keyevent KEYCODE_BACK",[c.args[0] for c in app.shell.call_args_list])
        self.assertEqual(sum("RECORD_AUDIO" in c.args[0] for c in app.shell.call_args_list),2)

    def test_emulator_and_permission_guards(self):
        app=Smoke("physical-device",Path("."))
        app.shell=Mock()
        with self.assertRaisesRegex(Failure, "emulator serial"):
            app.start()
        app.shell.assert_not_called()
        app.serial="emulator-5554"
        for values in (["0"],["1","34"],["1","35","arm64-v8a"],["1","35","x86_64","0"],
                       ["1","35","x86_64","1","flags=[ HAS_CODE DEBUGGABLE ]"],
                       ["1","35","x86_64","1","flags=[ HAS_CODE ]","4732"]):
            app.shell=Mock(side_effect=values)
            with self.assertRaises(Failure):
                app.start()
        for state in ("", "android.permission.RECORD_AUDIO: granted=true", "unknown",
                      shell("RECORD_AUDIO")+"\nandroid.permission.RECORD_AUDIO: granted=true"):
            app.shell=Mock(return_value=state)
            with self.assertRaisesRegex(Failure, "microphone"):
                app.check_mic()
            self.assertTrue(app.shell.call_args.args[0].startswith("dumpsys package "+PACKAGE))

    def test_foreground_denies_external_dialog_or_lookalike(self):
        app=Smoke("emulator-5554",Path("."))
        app.alive=Mock()
        for name in ("com.android.permissioncontroller", PACKAGE+".other", "other."+PACKAGE):
            app.shell=Mock(return_value="mCurrentFocus=Window{ abc u0 "+name+"/.MainActivity}")
            with self.assertRaisesRegex(Failure,"foreground"):
                app.tap(screen("Next"),"Next")
            self.assertFalse(any(c.args[0].startswith("input") for c in app.shell.call_args_list))

    def test_voice_fallback_rejects_recorder_and_unidentified_screens(self):
        app=Smoke("emulator-5554",Path("."))
        app.shell=Mock()
        for labels in ((), ("Tap to speak",), ("Sign in to use voice", "Finish recording")):
            app.screen=Mock(return_value=screen("Type instead", *labels))
            with self.assertRaisesRegex(Failure, "microphone gate"):
                app.use_typing_fallback()
        app.shell.assert_not_called()

    def test_guest_onboarding_never_substitutes_authentication(self):
        app=Smoke("emulator-5554",Path("."))
        app.shell=Mock()
        for label in ("Continue to sign up", "Continue to sign in"):
            view=screen(label, "Continue")
            view[-1][2]["enabled"]="false"
            for state in (view, view[:1]):
                with self.assertRaisesRegex(Failure,"missing or disabled"):
                    app.tap(state,"Continue")
        for label, wrong in (("Continue as guest", "Continue as guest or sign in"),
                             ("Sign in", "Sign in with Google"), ("Next", "Next account")):
            with self.assertRaisesRegex(Failure,"missing or disabled"):
                app.tap(screen(wrong),label)
        app.shell.assert_not_called()

    def test_match(self):
        view = screen("How are you feeling\ntoday?", "Worried. Something is weighing on my mind.",
                      "Tired", "Uncertain, A new day", "Overwhelmedness")
        self.assertTrue(find(view, "How are you feeling today"))
        self.assertEqual(cards(view),{"Worried","Tired","Uncertain"})
        self.assertEqual(find(screen("How are you feeling? Check in","Check in"),"Check in",True),(455,240))
        self.assertFalse(find(view,"Worry"))
        self.assertEqual(nodes(b"<hierarchy><node package='unrelated' text='word' bounds='[0,0][1,1]'/></hierarchy>"),[])
        self.assertEqual(nodes(b"invalid"),[])

    def test_fatal_or_restart(self):
        app = Smoke("emulator-5554",Path("."))
        app.pid="1"
        app.shell=Mock(return_value="2")
        with self.assertRaises(Failure):
            app.alive()
        app.shell=Mock(return_value="1")
        app.adb=Mock(return_value=b"FATAL EXCEPTION: main")
        with self.assertRaises(Failure):
            app.alive()

    def test_sequence(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = Smoke("emulator-5554", Path(tmp))
            app.start=app.alive=Mock()
            app.width,app.height=1080,2400
            app.keyboard=Mock(return_value=False)
            app.shell=Mock(return_value=PACKAGE)
            app.adb=Mock(return_value=b"\x89PNG\r\n\x1a\nIEND\xaeB\x60\x82")
            choices=screen("What feels closest?",*[label+". Hint." for label in CARDS],"See my Promise")
            app.screen=Mock(side_effect=[
                screen("Opening"),screen("Introduction 1 of 3","Next","Sign in"),
                screen("Introduction 2 of 3","Next"),screen("Introduction 3 of 3","Sign in"),
                screen("Welcome back","Continue as guest","Continue offline as guest"),
                with_menu("How are you feeling?"),with_menu("Choose a feeling to start your Journey."),
                with_menu("How are you feeling?","Read & pray","Check in"),
                screen("How are you feeling today?","Choose feelings","Type it out","Use voice"),
                field("","Your words",focused=False),field("","Your words"),field(DRAFT,"Your words","Find my feeling"),
                choices,choices,screen("Psalm 46:1","God is our refuge","Make a card","Guided prayer","Amen.","Edit prayer"),
                choices,screen(DRAFT)])
            with patch("smoke.time.sleep"):
                app.run()
            self.assertEqual(len(app.shots),10)
            self.assertEqual(sum("KEYCODE_BACK" in c.args[0] for c in app.shell.call_args_list),2)
            commands=[c.args[0] for c in app.shell.call_args_list if c.args[0].startswith("input")]
            self.assertEqual(commands[:6],["input tap 455 240","input tap 455 240","input tap 455 240",
                                           "input tap 455 240","input tap 320 1020","input tap 80 1020"])
            self.assertEqual([cmd for cmd in commands if cmd.startswith("input text")],["input text I%sam%svery%sworried"])

    @patch("smoke.time.sleep")
    def test_extended_guest_sequence(self, _):
        with tempfile.TemporaryDirectory() as tmp:
            app = Smoke("emulator-5554", Path(tmp))
            app.alive=Mock()
            app.width,app.height=1080,2400
            app.keyboard=Mock(return_value=False)
            app.shell=Mock(return_value=PACKAGE)
            app.adb=Mock(return_value=b"\x89PNG\r\n\x1a\nIEND\xaeB`\x82")
            app.shots = ["%02d-original.png"%i for i in range(1,11)]
            choices=screen("What feels closest?",*CARDS,"See my Promise")
            reading=screen("Make a card","Guided prayer","Edit prayer")
            sheet=("Edit your prayer","Close editor","Use my words","Cancel")
            initial=field("A sample prayer",*sheet)
            changed=field(PRAYER,*sheet)
            keep="Keep for this session"
            ask=("What stands out?",keep)
            note=field(REFLECTION,*ask,str(len(REFLECTION))+" / 140 characters")
            applied=with_menu("Your space","3 days")
            applied[1][2]["checked"]="true"
            app.screen=Mock(side_effect=[
                screen(DRAFT,"Find my feeling"),choices,choices,reading,
                initial,reading,initial,changed,screen("Discard prayer edits?","Keep editing"),changed,
                screen("Your own words",PRAYER,keep,"Write a reflection"),
                field("",*ask,"0 / 140 characters",focused=False),field("",*ask),note,
                with_menu("History","Your first check-in","Saved on this device until you close the app.","Worried at 9:30 am"),
                screen("Make a card","Your own words",PRAYER,"Edit prayer","Read reflection"),
                note,reading,with_menu("Your first check-in"),
                screen("Your space","Save a copy of this session","Personal settings","Weekly goal","3 days"),
                screen("Weekly goal","Apply for this session"),with_menu("How are you feeling?"),applied
            ])
            app.run_extended()
            self.assertEqual(len(app.shots),19)
            self.assertEqual(app.shots[10],"11-editor.png")
            self.assertEqual(app.shots[-1],"19-guest-goal-applied.png")
            commands=[c.args[0] for c in app.shell.call_args_list]
            self.assertEqual([cmd for cmd in commands if cmd.startswith("input text ")],
                             ["input text "+t.replace(" ","%s") for t in [PRAYER,REFLECTION]])
            self.assertEqual(commands.count("input keyevent KEYCODE_BACK"),3)

    def test_extension_interrupted_after_original_proof(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"summary.json"
            def original(app):
                app.shots=["%02d.png"%i for i in range(1,11)]
            def fail(app):
                prior=json.loads(path.read_text())
                self.assertTrue(prior["corePassed"])
                self.assertEqual(prior["extended"],"running")
                self.assertEqual(len(prior["screenshots"]),10)
                app.step="editor-back"
                app.shots.append("11-editor.png")
                raise Failure("app exited or restarted")
            with patch.object(Smoke,"run",original),patch.object(Smoke,"run_extended",fail), \
                    patch("sys.argv",["smoke.py","--output",tmp,"--extended"]), patch("sys.stderr"):
                self.assertEqual(main(),1)
            summary=json.loads(path.read_text())
            self.assertTrue(summary["corePassed"])
            self.assertFalse(summary["passed"])
            self.assertEqual(summary["extended"],"failed")
            self.assertEqual(summary["stage"],"editor-back")
            self.assertEqual(len(summary["screenshots"]),11)

    def test_extension_rejects_unexpected_inputs(self):
        app=Smoke("emulator-5554",Path("."))
        app.shell=Mock()
        other=field("sample")
        other[0][2]["password"]="true"
        for view in (other, [], field("")+field("")):
            for options in ({}, {"draft":True}, {"prayer":True}):
                with self.assertRaises(Failure):
                    app.write_synthetic(view,**options)
        app.shell.assert_not_called()


if __name__=="__main__":
    unittest.main()
