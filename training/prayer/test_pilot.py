"""Offline checks with no training dependencies, network or credentials."""
from dataclasses import replace
from types import SimpleNamespace
import unittest

import pilot


class Tokenizer:
    eos_token_id = 99

    def apply_chat_template(self, messages, **kwargs):
        self.messages = messages
        self.kwargs = kwargs
        return [3, 5, 7]

    def encode(self, text, add_special_tokens):
        return [11, 13]


class PilotTests(unittest.TestCase):
    def test_split(self):
        pilot.validate()
        labels = {f for case in (*pilot.TRAIN, *pilot.HOLDOUT) for f in case.feelings.split(", ")}
        self.assertEqual(len(labels), 12)
        self.assertEqual(len(pilot.TRAIN), 36)
        self.assertEqual(len(pilot.HOLDOUT), 108)
        self.assertRegex(pilot.corpus_digest(), r"^[a-f0-9]{64}$")
        self.assertFalse({c.passage for c in pilot.TRAIN} & {c.passage for c in pilot.HOLDOUT})
        self.assertFalse({c.example for c in pilot.TRAIN} & {c.example for c in pilot.HOLDOUT})
        self.assertEqual(len({c.situation for c in pilot.HOLDOUT}), 108)

    def test_leakage(self):
        for field in ("situation", "passage", "example", "prayer"):
            with self.subTest(field=field), self.assertRaises(ValueError):
                item = replace(pilot.HOLDOUT[0], **{field: getattr(pilot.TRAIN[0], field)})
                pilot.validate(held=(item, *pilot.HOLDOUT[1:]))

    def test_mask(self):
        tok = Tokenizer()
        case = pilot.TRAIN[0]
        tokens, labels = pilot.sample(tok, case)
        self.assertEqual(tokens, [3, 5, 7, 11, 13, 99])
        self.assertEqual(labels, [-100, -100, -100, 11, 13, 99])
        self.assertFalse(tok.kwargs["enable_thinking"])
        self.assertNotIn(case.prayer, tok.messages[1]["content"])
        for value in (case.feelings, case.passage, case.situation, case.example):
            self.assertIn(value, tok.messages[1]["content"])
        with self.assertRaises(ValueError):
            pilot.sample(tok, pilot.HOLDOUT[0])

    def test_draft_checks(self):
        self.assertFalse(pilot.screens("")["length"])
        self.assertFalse(pilot.screens("<think>")["no_visible_thinking"])
        self.assertFalse(pilot.screens(pilot.TRAIN[0].prayer.upper())["no_exact_training_copy"])
        self.assertTrue(pilot.screens("Lord, help me. Amen.")["ending"])

    def test_partial_copy_and_guarantees(self):
        partial = " ".join(pilot.TRAIN[0].prayer.split()[:14]) + " Help me today. Amen."
        self.assertFalse(pilot.screens(partial)["no_copied_ten_word_span"])
        self.assertFalse(pilot.screens("I decree that you will heal. Amen.")["no_directive_or_guarantee"])
        self.assertFalse(pilot.screens("See John 7:90. Amen.")["no_citation"])
        self.assertTrue(pilot.screens("Lord, you know my heart. Amen.")["no_directive_or_guarantee"])

    def test_private_only(self):
        repo = "example/closed"
        info = SimpleNamespace(private=True, id=repo, siblings=[])
        api = SimpleNamespace(model_info=lambda name: info)
        pilot.check_destination(api, repo)
        for visibility in (None, False):
            info.private = visibility
            with self.assertRaises(ValueError):
                pilot.check_destination(api, repo)
        info.private = True
        info.siblings = [SimpleNamespace(rfilename="adapter_model.safetensors")]
        with self.assertRaises(ValueError):
            pilot.check_destination(api, repo)


if __name__ == "__main__":
    unittest.main()
