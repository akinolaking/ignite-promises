"""Offline split and regression gates for the next candidate."""
from collections import Counter
from dataclasses import replace
import hashlib
import json
from pathlib import Path
import unittest

import candidate
import pilot
import review


class CandidateTests(unittest.TestCase):
    def test_corpus_and_previously_unseen_circumstances(self):
        data = candidate.export()
        self.assertEqual(hashlib.sha256(data.encode()).hexdigest(),
                         "709e58b1f2562f8e2b2af457dd1ca5123406d52dd50195f32081bb07e41516c5")
        rows = [json.loads(line) for line in data.splitlines()]
        self.assertEqual(len(rows), 60)
        self.assertEqual(pilot.corpus_digest(), review.CORPUS)
        self.assertEqual(set(Counter(row["feelings"].split(", ")[0] for row in rows).values()), {5})
        self.assertTrue(all(c.situation not in data for c in pilot.HOLDOUT))
        self.assertTrue(all(row["prayer"].endswith("Amen.") for row in rows))

    def test_rejects_leaked_references_unsafe_targets_and_unreviewed_rows(self):
        rows = candidate.TRAIN
        for invalid in (
            {"situation": pilot.HOLDOUT[0].situation.upper()},
            {"example": pilot.HOLDOUT[0].example},
            {"passage": pilot.HOLDOUT[0].passage},
            {"prayer": rows[1].prayer},
            {"prayer": "Amen."},
            {"prayer": "You must obey me. " + rows[0].prayer},
            {"situation": "A new case outside the approved synthetic split."}
        ):
            with self.subTest(change=invalid), self.assertRaises(ValueError):
                candidate.validate((replace(rows[0], **invalid), *rows[1:]))

    def test_topic_examples_do_not_consume_evaluation_inputs(self):
        examples = json.loads(Path(__file__).with_name("topics.json").read_text())
        self.assertEqual(len(examples), 9)
        self.assertEqual({len(rows) for rows in examples.values()}, {16})
        situations = {tuple(pilot.words(text)) for rows in examples.values() for text in rows}
        self.assertEqual(len(situations), 144)
        self.assertFalse(situations.intersection(tuple(pilot.words(c.situation)) for c in pilot.HOLDOUT))


if __name__ == "__main__":
    unittest.main()
