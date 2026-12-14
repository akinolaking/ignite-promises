"""Offline checks for the guest smoke driver. No device or credentials."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock
import xml.etree.ElementTree as ET

from smoke import Smoke, Failure, PACKAGE, CARDS, SCENES, DRAFT, nodes, find, cards


def screen(*labels):
    tree = ET.Element("hierarchy")
    for i, label in enumerate(labels):
        ET.SubElement(tree, "node", {
            "package":PACKAGE, "bounds":f"[10,{100+i*100}][900,{180+i*100}]",
            "text":label if i%2 else "", "content-desc":label if not i%2 else "",
            "enabled":"true", "class":"android.widget.EditText" if label=="Your words" else "android.view.View"
        })
    return nodes(ET.tostring(tree)+b"\nUI hierarchy dumped")


class Checks(unittest.TestCase):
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
            from unittest.mock import patch
            with patch("smoke.time.sleep"):
                app.run()
            self.assertEqual(len(app.shots),10)
            self.assertEqual(sum("KEYCODE_BACK" in c.args[0] for c in app.shell.call_args_list),2)


if __name__=="__main__":
    unittest.main()
