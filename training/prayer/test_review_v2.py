"""No live model, private report or provider credentials."""
from contextlib import nullcontext
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import review_v2 as review


def fixture():
    job = review.job
    fake = SimpleNamespace(disable_adapter=nullcontext)
    with patch.object(job, "generate", return_value=["Father, synthetic phrase. Amen."] * 108):
        report = job.report_for(fake, None, None, job.verified_training(), [1.2] * job.STEPS)
    return dict(report, config_sha256=sha256(b"config").hexdigest(), weights_sha256=sha256(b"weights").hexdigest())


class ReportTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.source = json.dumps(fixture())

    def test_no_drafts_or_approval(self):
        summary = review.verify(json.loads(self.source))
        self.assertFalse(summary["release_approved"] or summary["artifact_digests_verified"])
        self.assertTrue(summary["manual_review_required"])
        self.assertEqual(summary["adapter"]["metrics"]["distinct_nonempty_drafts"], 1)
        self.assertNotIn("synthetic phrase", json.dumps(summary))
        self.assertIn("eval-103", summary["adapter"]["flagged_cases"]["manual_direction_check"])

    def test_verify_digests_and_cli(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            path = root/"synthetic-review.json"
            path.write_text(self.source)
            (root/"adapter_model.safetensors").write_bytes(b"weights")
            (root/"adapter_config.json").write_bytes(b"config")
            command = [sys.executable, "-I", "-B", review.__file__, str(path), "--artifacts", directory]
            output = subprocess.run(command, cwd=directory, capture_output=True)
            self.assertEqual(output.returncode, 3)
            self.assertTrue(json.loads(output.stdout)["artifact_digests_verified"])
            (root/"adapter_config.json").write_bytes(b"changed")
            output = subprocess.run(command, cwd=directory, capture_output=True)
            self.assertEqual(output.returncode, 2)
            self.assertNotIn(b"synthetic phrase", output.stderr)

    def test_reject_tampering(self):
        for trail in (("release_approved",), ("fresh_holdout_evaluated",), ("data_sha256",),
                      ("results", "baseline", 2, "case_id"), ("results", "adapter", 3, "draft"),
                      ("recipe", "lr", 0), ("metrics", "adapter", "v1_mechanical_pass")):
            report = target = json.loads(self.source)
            for key in trail[:-1]:
                target = target[key]
            target[trail[-1]] = True
            with self.subTest(trail=trail), self.assertRaises(ValueError):
                review.verify(report)


if __name__ == "__main__":
    unittest.main()
