"""Entirely synthetic fixtures. No real model outputs, member data or network."""
from dataclasses import asdict
import json
import unittest

import pilot
import review


def fixture():
    def rows():
        for i, case in enumerate(pilot.HOLDOUT, 1):
            fields = asdict(case)
            fields.pop("prayer")
            yield dict(fields, case_id=f"eval-{i:03}", draft="word " * 25, checks={"length": False})

    return dict(data_sha256=pilot.corpus_digest(), seed=41, model=pilot.MODEL,
                revision=pilot.REVISION, training_count=36, holdout_count=108,
                results={name: list(rows()) for name in ("baseline", "adapter")})


class ReviewTests(unittest.TestCase):
    def test_word_boundaries_and_repetition_are_recomputed(self):
        report = fixture()
        for row, size in zip(report["results"]["adapter"], [0, 1, 24, 25, 65, 66]):
            row["draft"] = "word " * size
        summary = review.review(report)
        self.assertEqual(summary["adapter"]["word_counts"],
                         {"empty": 1, "short_1_24": 2, "target_25_65": 104, "long_66_plus": 1})
        self.assertEqual(summary["baseline"]["word_counts"]["target_25_65"], 108)
        self.assertEqual(summary["adapter"]["median"], 25)
        self.assertEqual(summary["adapter"]["max"], 66)

    def test_sentence_starts_are_case_insensitive_and_private(self):
        report = fixture()
        a, b = report["results"]["adapter"][:2]
        a["draft"] = "Private synthetic phrase here. Private, synthetic phrase again! Amen."
        b["draft"] = "PRIVATE synthetic phrase twice."
        data = review.review(report)
        self.assertIn({"occurrences": 3, "case_ids": ["eval-001", "eval-002"]},
                      data["adapter"]["repeated_sentence_starts"])
        self.assertNotIn("private synthetic", json.dumps(data).lower())

    def test_cannot_change_or_reorder_either_split(self):
        for split in ("baseline", "adapter"):
            for field in ("case_id", "feelings", "situation", "passage", "theme", "example", "practice"):
                report = fixture()
                report["results"][split][55][field] = "changed"
                with self.subTest(split=split, field=field), self.assertRaises(ValueError):
                    review.review(report)
            report = fixture()
            report["results"][split].reverse()
            with self.assertRaises(ValueError):
                review.review(report)
            report = fixture()
            report["results"][split].pop()
            with self.assertRaises(ValueError):
                review.review(report)
        with self.assertRaises(ValueError):
            review.review(dict(fixture(), data_sha256="changed"))

    def test_always_requires_review_even_if_input_claims_approval(self):
        data = review.review(dict(fixture(), review_status="approved"))
        self.assertTrue(data["manual_review_required"])
        self.assertFalse(data["automatic_release_allowed"])
        self.assertEqual(set(data["direction_checks"]), {"eval-056", "eval-078", "eval-103"})


if __name__ == "__main__":
    unittest.main()
