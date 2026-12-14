"""Offline checks for the guest smoke driver. No device or credentials."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch
import xml.etree.ElementTree as ET

from smoke import Smoke, Failure, PACKAGE, CARDS, SCENES, DRAFT, PRAYER, REFLECTION, main, nodes, find, cards, main_section


def screen(*labels):
    tree = ET.Element("hierarchy")
    for i, label in enumerate(labels):
        ET.SubElement(tree, "node", {
            "package":PACKAGE, "bounds":f"[10,{100+i*100}][900,{180+i*100}]",
            "text":label if i%2 else "", "content-desc":label if not i%2 else "",
            "enabled":"true", "class":"android.widget.EditText" if label=="Your words" else "android.view.View"
        })
    return nodes(ET.tostring(tree)+b"\nUI hierarchy dumped")


def field(value, *labels, focused=True):
    result = screen(*labels)
    attrs = {"class":"android.widget.EditText","text":value,"focused":str(focused).lower()}
    return result + [([value, ""], (400, 740), attrs)]


class Checks(unittest.TestCase):
    @patch("smoke.time.sleep")
    def test_navigation_uses_only_tabs_and_both_back_controls(self, _):
        def with_menu(*labels):
            return screen(*labels) + [(["", name], (80 + 120 * i, 1020),
                                       {"clickable":"true","enabled":"true"})
                                       for i, name in enumerate(("Today","Journey","Listen","You"))]

        today = with_menu("How is your heart today?", "Use voice", "Your Journey to date")
        self.assertEqual(main_section(today,"Journey"),(200,1020))
        self.assertIsNone(main_section(screen("Journey"),"Journey"))
        app = Smoke("emulator-5554",Path("."))
        app.width,app.height=1080,2400
        app.screen=Mock(side_effect=[today,with_menu("Your days"),with_menu("Songs for today"),
                                     with_menu("Your space"),today,screen("Type instead"),
                                     screen("Your words","Back"),today,screen("Type instead"),
                                     screen("Your words","Back"),today])
        app.shell=Mock()
        app.keyboard=Mock(return_value=False)
        app.capture=Mock()
        app.run_navigation()
        self.assertEqual(app.capture.call_count,6)
        self.assertIn("input keyevent KEYCODE_BACK",[c.args[0] for c in app.shell.call_args_list])

    def test_match(self):
        view = screen("How is your heart\ntoday?", "Worried, Something is weighing on my mind.", "Tired")
        self.assertTrue(find(view, "How is your heart today"))
        self.assertEqual(cards(view),{"Worried","Tired"})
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
            choices=screen("What feels closest?",*CARDS,"See my Promise")
            app.screen=Mock(side_effect=[
                screen("Promises",SCENES[0],"Next"),screen(SCENES[1],"Next"),screen(SCENES[2],"Begin"),
                screen("How is your heart today?","Check in"),
                screen("How is your heart today?","Describe how I feel"),
                screen("Your words"), screen(DRAFT,"Find my feeling"),
                choices,choices,screen("Psalm 46:1","God is our refuge","Make a card","Guided prayer","Amen.","Edit prayer"),
                choices,screen(DRAFT)])
            with patch("smoke.time.sleep"):
                app.run()
            self.assertEqual(len(app.shots),10)
            self.assertEqual(sum("KEYCODE_BACK" in c.args[0] for c in app.shell.call_args_list),2)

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
            app.screen=Mock(side_effect=[
                screen(DRAFT,"Find my feeling"),choices,choices,reading,
                initial,reading,initial,changed,screen("Discard prayer edits?","Keep editing"),changed,
                screen("Your own words",PRAYER,keep,"Write a reflection"),
                field("",*ask,"0 / 140 characters",focused=False),field("",*ask),note,
                screen("Your days.","Saved on this device until you close the app.","Last 30 days","Worried, Psalm 46:1 · Reflection"),
                screen("Make a card","Your own words",PRAYER,"Edit prayer","Read reflection"),
                note,reading,screen("Your days."),screen("Your account"),
                screen("Personal settings","Weekly goal","3 days"),screen("Weekly goal","Apply for this session"),
                screen("How is your heart today?", "This week, 1 of 3 days. Open Journey")
            ])
            app.run_extended()
            self.assertEqual(len(app.shots),19)
            self.assertEqual(app.shots[10],"11-editor.png")
            self.assertEqual(app.shots[-1],"19-guest-goal-applied.png")
            commands=[c.args[0] for c in app.shell.call_args_list]
            self.assertEqual([cmd for cmd in commands if cmd.startswith("input text ")],
                             ["input text "+t.replace(" ","%s") for t in [PRAYER,REFLECTION]])
            self.assertEqual(commands.count("input keyevent KEYCODE_BACK"),4)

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
            with self.assertRaises(Failure):
                app.write_synthetic(view)
        app.shell.assert_not_called()


if __name__=="__main__":
    unittest.main()
