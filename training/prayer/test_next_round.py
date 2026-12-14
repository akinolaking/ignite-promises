"""Offline split safeguards. No sealed file is read during the test suite."""
from collections import Counter
from dataclasses import replace
from hashlib import sha256
import json
import unittest

import next_round as run
import pilot
from review import CORPUS


class NextRoundTests(unittest.TestCase):
    def test_fixed_export_and_balance(self):
        rows=run.training_rows()
        self.assertEqual(len(rows),120)
        self.assertEqual(set(Counter(c.feelings.split(", ")[0] for c in rows).values()),{10})
        self.assertEqual(len(tuple(run.additions())),48)
        self.assertEqual(run.length_summary([len(pilot.words(c.prayer)) for c in rows]),
                         {"min":25,"median":35,"max":50,"short":0,"target":120,"long":0})
        self.assertEqual(len({c.passage for c in rows}&{c.passage for c in pilot.HOLDOUT}),12)
        data=run.export()
        self.assertEqual(sha256(data.encode()).hexdigest(),
                         "47cf8bfd35ea950ed3a2b6d3b589ad89a3ac6e275ba0b1f93b7df4883b1ad7ff")
        for c,line in zip(rows,data.splitlines(),strict=True):
            messages=json.loads(line)["messages"]
            self.assertEqual(messages[:-1],run.messages(c))
            self.assertEqual(messages[-1],{"role":"assistant","content":c.prayer})

    def test_corrected_prompt_preserves_evidence(self):
        cases=[c for c in pilot.HOLDOUT if c.theme=="trust in fear"]
        self.assertTrue(cases)
        for c in cases:
            self.assertIn(run.PHRASE,run.messages(c)[1]["content"])
            self.assertEqual(c.theme,"trust in fear")
        self.assertEqual(pilot.corpus_digest(),CORPUS)
        self.assertNotIn("trust in fear",run.export())

    def test_leakage_repetition_unsafe_outputs_and_missing_seal(self):
        rows=run.training_rows()
        for change in (
            {"situation":pilot.HOLDOUT[0].situation.upper()},
            {"prayer":rows[1].prayer},
            {"prayer":"You must obey. "+rows[0].prayer},
            {"theme":"trust in fear"}
        ):
            with self.subTest(change=change), self.assertRaises(ValueError):
                run.validate((replace(rows[0],**change),*rows[1:]))
        with self.assertRaises(ValueError):
            run.verify_seal(run.HERE/"training_additions.jsonl")

    def test_preliminary_snapshot(self):
        report=json.loads((run.HERE/"preliminary_review.json").read_text())
        self.assertEqual(report["status"],"preliminary")
        self.assertFalse(report["release_approved"])
        self.assertEqual(report["sha256"],run.REVIEW)
        self.assertEqual(report["lengths"],{"min":11,"median":23,"max":52,"short":64,"target":44,"long":0})
        self.assertEqual(len(set(report["meaning_fail_ids"])),37)
        self.assertEqual(report["meaning_fail"],report["both_fail"]+report["mechanics_only"])
        self.assertEqual(report["mechanical_pass"],report["both_pass"]+report["mechanics_only"])
        self.assertEqual([report[k] for k in ("both_pass","mechanics_only","meaning_only","both_fail")],
                         [22,22,49,15])
        self.assertTrue(set(report["direction_flags"])<=set(report["meaning_fail_ids"]))


if __name__=="__main__":
    unittest.main()
